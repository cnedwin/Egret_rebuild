// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { findBrowser } from '../server/playtest.mjs';
import { wechatArchive } from '../server/weapp-delivery.mjs';
import { convertWechatPictures } from '../server/weapp-images.mjs';

// Our 3 x 2 canvas, encoded by Chromium without the optional sRGB profile.
// Top row: red, transparent, half-blue. Bottom row: green, white, black.
const lossless = Buffer.from(
  'UklGRjYAAABXRUJQVlA4TCkAAAAvAkAAEC8gEEjaH3qN+RcQFPk/moCg6DnTA3hqlA0EApSpwkMR/Y/5AAA=',
  'base64'
);
const extended = Buffer.from(
  'UklGRn4AAABXRUJQVlA4WAoAAAAQAAAAAgAAAQAAQUxQSAcAAAAA/wCA////AFZQOCBQAAAAsAEAnQEqAwACAAEAGiWgAnQBDv4C7AD+9f//sQTl/k/rf/6pPVzQoxrU/xBjp5Axfmf/RgX5//1N//Sb15/2MC/P/+pv7DS49WSwldiWAAA=',
  'base64'
);
// The same canvas painted solid red, encoded as a simple lossy VP8 frame.
const opaque = Buffer.from(
  'UklGRj4AAABXRUJQVlA4IDIAAADQAQCdASoDAAIAAQAaJaACdLoB+AADsAD+9r4H/rK/mV/Mr/au//e6f73T/e6f/vZIAA==',
  'base64'
);
const browser = { skip: !findBrowser() && 'Set WING_TEST_BROWSER_EXE to test WebP conversion in Chromium' };

test('a project without WebP needs no conversion', async () => {
  const files = { 'cover.png': lossless, 'sprite.webp.json': new Uint8Array() };
  assert.deepEqual(await convertWechatPictures(files), new Map());
});

test(
  'only WebP entries become PNG buffers under their original keys, preserving pixels and input views',
  browser,
  async () => {
    const storage = new Uint8Array(lossless.length + 4).fill(42);
    storage.set(lossless, 2);
    const before = storage.slice();
    const files = Object.freeze({
      'assets/a.webp': storage.subarray(2, -2),
      'cover.jpg': new Uint8Array(),
      'other/a.WEBP': extended,
      'red.webp': opaque
    });
    const converted = await convertWechatPictures(files);
    assert.deepEqual([...converted.keys()], ['assets/a.webp', 'other/a.WEBP', 'red.webp']);
    assert.deepEqual(storage, before);
    for (const [name, png] of converted) {
      assert.ok(Buffer.isBuffer(png));
      assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
      const { width, height, rgba } = decodePngToRgba(png);
      assert.deepEqual([width, height], [3, 2]);
      const alpha = [...rgba].filter((_, i) => i % 4 === 3);
      assert.deepEqual(alpha, name === 'red.webp' ? [255, 255, 255, 255, 255, 255] : [255, 0, 128, 255, 255, 255]);
      if (name === 'assets/a.webp') {
        assert.deepEqual(
          [...rgba],
          [255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 128, 0, 255, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]
        );
      }
    }
  }
);

test('WeChat archive converts only WebP files reached through sheet and Spine references', browser, async t => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-wechat-images-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true, maxRetries: 3 }));
  const wing = path.join(import.meta.dirname, '..');
  const options = {
    projectDir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  };
  const assets = path.join(projectDir, 'assets');
  fs.mkdirSync(path.join(assets, 'art'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'wing.project.json'), JSON.stringify({ id: 'images', title: 'Images' }));
  fs.writeFileSync(
    path.join(projectDir, 'game.mjs'),
    "const art = ['assets/run.sheet.json', 'assets/hero.spine.json'];"
  );
  const sheet = { frames: ['./assets/art/frame.webp?v=1'], previewUrl: 'assets/unused.webp' };
  const spine = {
    _wingSpineMeta: {
      textureUrl: '/assets/art/hero.webp',
      pageUrls: { second: '/games-live/images/assets/art/page.WEBP#page' }
    }
  };
  const sources = {
    'run.sheet.json': Buffer.from(JSON.stringify(sheet)),
    'hero.spine.json': Buffer.from(JSON.stringify(spine)),
    'art/frame.webp': lossless,
    'art/hero.webp': opaque,
    'art/page.WEBP': extended,
    'unused.webp': Buffer.from('invalid'),
    'unused.sheet.json': Buffer.from('invalid')
  };
  for (const [name, bytes] of Object.entries(sources)) fs.writeFileSync(path.join(assets, name), bytes);

  const files = unzipSync(await wechatArchive(options));
  const root = 'subpackages/assets/';
  const read = name => JSON.parse(strFromU8(files[root + name]));
  const { frames, previewUrl } = read('run.sheet.json');
  assert.equal(previewUrl, undefined);
  const meta = read('hero.spine.json')._wingSpineMeta;
  const urls = [frames[0], meta.textureUrl, meta.pageUrls.second];
  assert.deepEqual(
    urls,
    ['art/frame.webp', 'art/hero.webp', 'art/page.WEBP'].map(name => root + name + '.png')
  );
  for (const url of urls) {
    const { width, height } = decodePngToRgba(Buffer.from(files[url]));
    assert.deepEqual([width, height], [3, 2]);
  }
  assert.equal(
    Object.keys(files).some(name => /\.webp$|unused/i.test(name)),
    false
  );
  for (const [name, bytes] of Object.entries(sources))
    assert.deepEqual(fs.readFileSync(path.join(assets, name)), bytes);

  const outside = path.join(projectDir, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'hidden.webp'), lossless);
  const setFrame = url => fs.writeFileSync(path.join(assets, 'run.sheet.json'), JSON.stringify({ frames: [url] }));
  setFrame('assets/../outside/hidden.webp');
  await assert.rejects(wechatArchive(options), /Invalid WeChat asset reference/);
  fs.symlinkSync(outside, path.join(assets, 'redirect'), 'junction');
  setFrame('assets/redirect/hidden.webp');
  await assert.rejects(wechatArchive(options), /图片超出工程资源目录/);
});

function rejects(bytes, reason) {
  return assert.rejects(convertWechatPictures({ 'art/bad.webp': bytes }), error => {
    assert.match(error.message, /art\/bad\.webp/);
    assert.match(error.message, reason);
    return true;
  });
}

test('rejects wrong formats, broken RIFF lengths, truncated chunks and inconsistent canvas sizes', async () => {
  const overrun = Buffer.from(lossless);
  overrun.writeUInt32LE(0xffffffff, 16);
  const mismatch = Buffer.from(extended);
  mismatch[24] = 3;
  const badSignature = Buffer.from(opaque);
  badSignature[23] = 0;
  for (const bytes of [Buffer.from('<svg/>'), lossless.subarray(0, -1), overrun, mismatch, badSignature]) {
    await rejects(bytes, /损坏/);
  }
});

test('rejects both the animation flag and animation chunks even with the flag cleared', async () => {
  const flagged = Buffer.from(extended);
  flagged[20] |= 2;
  await rejects(flagged, /动画/);
  for (const tag of ['ANIM', 'ANMF']) {
    const bytes = Buffer.from(extended);
    bytes.write(tag, 30);
    await rejects(bytes, /动画/);
  }
});

test('bounds the file, extended canvas and actual VP8 and VP8L frames before decoding', async () => {
  const canvas = Buffer.from(extended);
  canvas.writeUIntLE(0xffffff, 24, 3);
  const frame = Buffer.from(extended);
  frame.writeUInt16LE(16383, frame.indexOf('VP8 ') + 14);
  const area = Buffer.from(lossless);
  area.writeUInt32LE(4096 | (4096 << 14), 21); // 4097 x 4097
  for (const bytes of [canvas, frame, area, new Uint8Array(16 * 1024 * 1024 + 1)]) {
    await rejects(bytes, /过大/);
  }
});

test('rejects a corrupt compressed stream even when its static header is valid', browser, async () => {
  const corrupt = Buffer.from(lossless);
  corrupt.fill(0xff, 25, corrupt.length - 1);
  await rejects(corrupt, /解码/);
});
