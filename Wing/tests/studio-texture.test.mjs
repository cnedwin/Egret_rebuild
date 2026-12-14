// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { settleStudioArt, prepareStudioEdit } from '../server/game-studio.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { OPAQUE_PNG_MAX_BYTES, shippedAssets, slimPictures } from '../server/art-weight.mjs';
import { captureComposition } from '../server/playtest.mjs';
import { createWingServer } from '../server/index.mjs';

// Original two-by-two fixtures. The extra chunk is opaque test data, not a signed assertion.
function chunk(name, body = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(body.length + 12);
  bytes.writeUInt32BE(body.length);
  bytes.write(name, 4, 4, 'ascii');
  body.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}
const metadata = chunk('caBX', Buffer.from('sample'));
const srgb = chunk('sRGB', Buffer.of(0));
function picture(type = 6, before = [], after = [], tint) {
  const header = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, type, 0, 0, 0]);
  const pixel = tint ?? (type === 6 ? [255, 0, 0, 255] : type === 2 ? [255, 0, 0] : [53]);
  const row = [0, ...pixel, ...pixel];
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    ...before,
    chunk('IDAT', deflateSync(Buffer.from([...row, ...row]))),
    ...after,
    chunk('IEND')
  ]);
}

const previewId = 'paper';
function fixture(t, images, cutout = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-texture-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, previewId);
  const assets = path.join(dir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const slots = Object.entries(images).map(([id, bytes]) => {
    const file = 'assets/' + id + '.png';
    fs.writeFileSync(path.join(dir, file), bytes);
    return { id, kind: 'sprite2d', file, cutout };
  });
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: 'Paper', slots }));
  return { home, gamesRoot, dir, assets };
}

test('a studio import preserves the original, uses the exact PNG image stream and reuses the runtime file', async t => {
  const images = {
    rgb: picture(2, [metadata]),
    rgba: picture(6, [metadata, srgb]),
    withColour: picture(2, [srgb, metadata])
  };
  const { dir, assets } = fixture(t, images);
  const slots = await settleStudioArt(dir, { previewId });
  const names = fs.readdirSync(assets, { recursive: true }).sort();
  const prefix = '/games-live/' + previewId + '/';
  const modified = [];
  for (const slot of slots) {
    assert.equal(slot.file, 'assets/' + slot.id + '.png');
    assert.deepEqual(fs.readFileSync(path.join(dir, slot.file)), images[slot.id]);
    assert.ok(slot.url.startsWith(prefix + 'assets/'));
    assert.notEqual(slot.url, prefix + slot.file);
    const file = path.join(dir, slot.url.slice(prefix.length));
    const expected = slot.id === 'rgb' ? picture(2) : picture(slot.id === 'rgba' ? 6 : 2, [srgb]);
    assert.deepEqual(fs.readFileSync(file), expected);
    fs.utimesSync(file, 100000, 100000);
    modified.push(file);
  }
  assert.equal(slots.length, Object.keys(images).length);
  assert.deepEqual(await settleStudioArt(dir, { previewId }), slots);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots, slots);
  assert.deepEqual(fs.readdirSync(assets, { recursive: true }).sort(), names);
  for (const file of modified) assert.equal(fs.statSync(file).mtimeMs, 100000000);
  const expected = new Set(slots.map(slot => slot.url.slice((prefix + 'assets/').length)));
  assert.deepEqual(shippedAssets(dir), expected);
  // A separate consumer which explicitly references an original file still needs it on disk.
  fs.writeFileSync(path.join(dir, 'game.mjs'), "export const credit = 'assets/rgb.png';");
  assert.deepEqual(shippedAssets(dir), new Set([...expected, 'rgb.png']));
});

test('editing keeps a source associated with its display copy, while an unrelated valid copy cannot hide that source', async t => {
  const { home, dir } = fixture(t, { first: picture(2, [metadata]), second: picture(6, [metadata]) });
  const slots = await settleStudioArt(dir, { previewId });
  const next = path.join(home, 'next');
  await prepareStudioEdit({
    dir: next,
    source: dir,
    previewId: 'edit',
    projectId: previewId,
    request: 'Refine movement',
    slots
  });
  const after = JSON.parse(fs.readFileSync(path.join(next, 'wing.game.json'), 'utf8'));
  assert.equal(after.slots[0].file, 'assets/first.png');
  assert.equal(after.slots[1].file, 'assets/second.png');
  const stage = JSON.parse(fs.readFileSync(path.join(next, 'slots.json'), 'utf8'));
  assert.equal(stage.slots[0].url, slots[0].url.replace('/paper/', '/edit/'));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({ items: ['first'] }));
  assert.ok(shippedAssets(dir).has('first.png'));
  fs.rmSync(path.join(dir, 'tables.json'));
  slots[0].url = slots[1].url;
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }));
  assert.ok(shippedAssets(dir).has('first.png'));
});

test('ordinary art and unsupported or damaged inputs keep their original URL and cannot acquire a converted file', async t => {
  const badMetadata = Buffer.from(metadata);
  badMetadata[badMetadata.length - 1] ^= 1;
  const badPixels = picture(6, [metadata]);
  badPixels[badPixels.length - 13] ^= 1;
  const images = {
    plain: picture(),
    rgb: picture(2, [srgb]),
    badMetadata: picture(6, [badMetadata]),
    badPixels,
    truncated: picture(6, [metadata]).subarray(0, -3),
    unknown: picture(6, [metadata, chunk('vpAg')]),
    duplicate: picture(6, [metadata, metadata]),
    misplaced: picture(6, [], [metadata]),
    grayscale: picture(0, [metadata])
  };
  const { dir, assets } = fixture(t, images);
  const names = fs.readdirSync(assets).sort();
  const slots = await settleStudioArt(dir, { previewId });
  assert.equal(slots.length, names.length);
  for (const slot of slots) {
    assert.equal(slot.url, '/games-live/paper/assets/' + slot.id + '.png');
    assert.deepEqual(fs.readFileSync(path.join(dir, slot.file)), images[slot.id]);
  }
  assert.deepEqual(fs.readdirSync(assets).sort(), names);
});

test('a declared cutout affects only the display texture and a bad manifest never triggers an in-place cutout', async t => {
  const leaf = picture(6, [metadata], [], [255, 0, 255, 255]);
  const bad = Buffer.from(leaf);
  bad[33 + metadata.length - 1] ^= 1;
  const { dir } = fixture(t, { leaf, bad }, true);
  const [ready, rejected] = await settleStudioArt(dir, { previewId });
  const bytes = fs.readFileSync(path.join(dir, ready.url.slice('/games-live/paper/'.length)));
  assert.equal(decodePngToRgba(bytes).rgba[3], 0);
  assert.deepEqual(fs.readFileSync(path.join(dir, ready.file)), leaf);
  assert.equal(rejected.url, '/games-live/paper/assets/bad.png');
  assert.deepEqual(fs.readFileSync(path.join(dir, rejected.file)), bad);
});

test('both slimming paths leave the original and its large opaque display copy intact on reimport', async t => {
  // No compression makes a small solid RGB image cross the normal JPEG threshold.
  const size = 324;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  const plain = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(size * (1 + 3 * size)), { level: 0 })),
    chunk('IEND')
  ]);
  const source = Buffer.concat([plain.subarray(0, 33), metadata, plain.subarray(33)]);
  assert.ok(plain.length > OPAQUE_PNG_MAX_BYTES);
  const { dir, assets } = fixture(t, { hero: source });
  fs.writeFileSync(path.join(assets, 'ordinary.png'), plain);
  const slots = await settleStudioArt(dir, { previewId });
  const display = path.join(dir, slots[0].url.slice('/games-live/paper/'.length));
  const names = fs.readdirSync(assets).sort();
  for (const lossless of [false, true]) {
    const result = await slimPictures(dir, async () => (lossless ? null : Buffer.from([0xff, 0xd8, 0xff, 0xd9])), {
      lossless
    });
    assert.deepEqual(result.jpegs, lossless ? [] : ['ordinary']);
    assert.equal(result.recompressed, lossless ? 1 : 0);
    assert.ok(fs.readFileSync(path.join(assets, 'hero.png')).equals(source));
    assert.ok(fs.readFileSync(display).equals(plain));
    assert.deepEqual(await settleStudioArt(dir, { previewId }), slots);
    result.restore();
    assert.deepEqual(fs.readdirSync(assets).sort(), names);
  }
});

test('the 3D stage rejects the original profile and renders the studio runtime copy in a high-quality capture', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async t => {
  const original = picture(6, [metadata]);
  const { home, gamesRoot, dir } = fixture(t, { leaf: original });
  const previous = process.env.EGRET_WING_HOME;
  let app, browser;
  try {
    process.env.EGRET_WING_HOME = home;
    fs.writeFileSync(
      path.join(dir, 'wing.project.json'),
      JSON.stringify({ id: previewId, title: 'Paper', mode: '3d', width: 960, height: 540, revision: 1 })
    );
    fs.writeFileSync(
      path.join(dir, 'game.mjs'),
      `import {wingPlay3d} from '/runtime/wing-sdk.mjs';
       await wingPlay3d({
         width:960,height:540,
         async setup(game,wing){
           game.box(1,1,1,0x112233);
           const url=location.search.includes('original')?'/games-live/paper/assets/leaf.png':wing.asset('leaf');
           await game.image(url,{x:480,y:270,width:64,height:64,layer:game.ui});
           wing.state({scene:'field'});
         }
       });`
    );
    await settleStudioArt(dir, { previewId });
    app = await createWingServer({ gamesRoot, port: 0 });
    const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    const capture = suffix =>
      captureComposition(browser, { url: previewOrigin + '/stage.html?project=paper' + suffix, outDir: home });
    const refused = await capture('&original=1');
    assert.match(refused.skipped, /WEB_PNG_PROFILE_UNSUPPORTED/);
    const ready = await capture('');
    assert.ok(ready.shot, ready.skipped);
    const { width, height, rgba } = decodePngToRgba(fs.readFileSync(ready.shot.file));
    const at = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    assert.ok(
      rgba[at] > 200 && rgba[at + 1] < 40 && rgba[at + 2] < 40,
      'the red image covered the box in the actual frame'
    );
    assert.deepEqual(fs.readFileSync(path.join(dir, 'assets/leaf.png')), original);
  } finally {
    await browser?.close();
    await app?.close();
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
  }
});
