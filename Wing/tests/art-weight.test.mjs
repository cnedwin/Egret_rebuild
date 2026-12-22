// SPDX-License-Identifier: Apache-2.0
// What a player downloads of a game's art (server/art-weight.mjs): the files a game ships, the weight Wing holds it to,
// and the pictures made smaller without changing what a player sees, or put back as they were.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import {
  artWeight,
  namingJpegs,
  OPAQUE_PNG_MAX_BYTES,
  pictureSize,
  projectOnly,
  recompressedPng,
  shippedAssets,
  slimPictures
} from '../server/art-weight.mjs';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-art-weight-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A PNG of `width` × `height`, of noise so that it does not compress, opaque unless `alpha` is given. */
function picture(width, height, { alpha = 255 } = {}) {
  const rgba = crypto.randomBytes(width * height * 4);
  for (let at = 3; at < rgba.length; at += 4) rgba[at] = alpha;
  return encodeRgbaToPng(width, height, rgba);
}

/** A game with a slot picture, a picture its tables name, the style picture and a sheet nothing uses. */
function game(t) {
  const dir = folder(t);
  const assets = path.join(dir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ width: 960, height: 540 }));
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({
      slots: [
        { id: 'bg', kind: 'sprite2d', file: 'assets/bg.png' },
        { id: 'town-bg', kind: 'sprite2d', file: 'assets/town-bg.png' },
        { id: 'hero', kind: 'sprite2d', file: 'assets/hero.png' }
      ]
    })
  );
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({ tiles: { rows: [{ id: 't1', art: 'tile-1' }] } }));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    "// The world is drawn to assets/style.png, the picture of the whole game.\nconst bg = wing.asset('bg') || 'assets/bg.png';\n"
  );
  fs.writeFileSync(path.join(assets, 'bg.png'), picture(640, 360));
  fs.writeFileSync(path.join(assets, 'town-bg.png'), picture(32, 32));
  fs.writeFileSync(path.join(assets, 'hero.png'), picture(200, 200, { alpha: 128 }));
  fs.writeFileSync(path.join(assets, 'tile-1.png'), picture(16, 16));
  fs.writeFileSync(path.join(assets, 'style.png'), picture(64, 64));
  fs.writeFileSync(path.join(assets, 'concept-sketch.png'), picture(16, 16));
  return dir;
}

test('a picture is read for its size and format without decoding it', () => {
  assert.deepEqual(pictureSize(picture(3, 2)), { format: 'png', width: 3, height: 2 });
  // A baseline JPEG's start-of-frame, after an APP0 segment.
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x1c, 0x03, 0xc0, 0x03
  ]);
  assert.deepEqual(pictureSize(Buffer.concat([jpeg, Buffer.alloc(16)])), { format: 'jpeg', width: 960, height: 540 });
  assert.equal(pictureSize(Buffer.from('not a picture')), null);
});

test('a game ships what its slots, code and tables name, and keeps the style picture and unused sheets', t => {
  const dir = game(t);
  assert.deepEqual([...shippedAssets(dir)].sort(), ['bg.png', 'hero.png', 'tile-1.png', 'town-bg.png']);
  assert.equal(projectOnly('style.jpg'), true);
  assert.equal(projectOnly('stylebook.png'), false);
});

test('a heavy opaque PNG, a picture larger than any screen and the style picture in code are found', t => {
  const dir = game(t);
  const assets = path.join(dir, 'assets');
  fs.writeFileSync(path.join(assets, 'bg.png'), picture(700, 400));
  assert.ok(fs.statSync(path.join(assets, 'bg.png')).size > OPAQUE_PNG_MAX_BYTES);
  fs.writeFileSync(path.join(assets, 'tile-1.png'), picture(2100, 4));
  let weight = artWeight(dir, { width: 960, height: 540 });
  assert.equal(weight.findings.length, 2, weight.findings.join(' | '));
  assert.match(weight.findings[0], /^1 opaque picture over 300 KB is a PNG \(bg\.png/);
  assert.match(weight.findings[1], /^1 picture is over 2048 pixels on the long side.*tile-1\.png 2100×4/);
  // A comment naming the style picture loads nothing; a string does.
  fs.appendFileSync(path.join(dir, 'src', 'main.ts'), "await game.image('assets/style.png');\n");
  weight = artWeight(dir, { width: 960, height: 540 });
  assert.match(weight.findings.at(-1), /loads assets\/style\.\*/);
});

test('slimming never turns an exact reference copy into a different file before export checks', async t => {
  const dir = game(t);
  const file = path.join(dir, 'assets', 'bg.png');
  const original = fs.readFileSync(file);
  fs.mkdirSync(path.join(dir, 'design'));
  fs.writeFileSync(path.join(dir, 'design', 'layout-1.png'), original);
  const slimmed = await slimPictures(dir, () => assert.fail('reference converted to JPEG'));
  assert.deepEqual(slimmed.jpegs, []);
  assert.deepEqual(fs.readFileSync(file), original);
});

test('opaque pictures become JPEGs named everywhere, others are written again losslessly, and all can go back', async t => {
  const dir = game(t);
  const assets = path.join(dir, 'assets');
  fs.writeFileSync(path.join(assets, 'bg.png'), picture(700, 400));
  // A PNG with more bytes than its pixels need: the lossless pass makes it smaller.
  const hero = decodePngToRgba(fs.readFileSync(path.join(assets, 'hero.png')));
  const before = new Map(
    [
      ...fs.readdirSync(assets).map(name => path.join(assets, name)),
      path.join(dir, 'wing.game.json'),
      path.join(dir, 'src', 'main.ts')
    ].map(file => [file, fs.readFileSync(file)])
  );
  const drawn = [];
  const slimmed = await slimPictures(dir, async (bytes, quality) => {
    drawn.push(quality);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(100)]);
  });
  assert.deepEqual(slimmed.jpegs, ['bg']);
  assert.deepEqual(drawn, [0.86]);
  assert.ok(fs.existsSync(path.join(assets, 'bg.jpg')) && !fs.existsSync(path.join(assets, 'bg.png')));
  const manifest = fs.readFileSync(path.join(dir, 'wing.game.json'), 'utf8');
  assert.match(manifest, /"assets\/bg\.jpg"/);
  // A file whose name only ends the same way keeps its name.
  assert.match(manifest, /"assets\/town-bg\.png"/);
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /'assets\/bg\.jpg'/);
  // The style picture is the project's, and is left as it was.
  assert.deepEqual(fs.readFileSync(path.join(assets, 'style.png')), before.get(path.join(assets, 'style.png')));
  const again = decodePngToRgba(fs.readFileSync(path.join(assets, 'hero.png')));
  assert.ok(Buffer.from(again.rgba).equals(Buffer.from(hero.rgba)), 'a PNG written again keeps its pixels');

  slimmed.restore();
  assert.ok(!fs.existsSync(path.join(assets, 'bg.jpg')));
  for (const [file, bytes] of before) assert.deepEqual(fs.readFileSync(file), bytes, file);
});

test('without the lossless pass, only the heavy opaque picture changes and every other PNG keeps its bytes', async t => {
  const dir = game(t);
  const assets = path.join(dir, 'assets');
  fs.writeFileSync(path.join(assets, 'bg.png'), picture(700, 400));
  const pngs = fs.readdirSync(assets).filter(name => name !== 'bg.png');
  const before = new Map(pngs.map(name => [name, fs.readFileSync(path.join(assets, name))]));
  // An opaque PNG stored with an alpha channel, which the lossless pass would store as RGB.
  const town = before.get('town-bg.png');
  assert.ok(recompressedPng(town).length < town.length, 'the lossless pass would have written town-bg.png again');
  const slimmed = await slimPictures(dir, async () => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(100)]), {
    lossless: false
  });
  assert.deepEqual(slimmed.jpegs, ['bg']);
  assert.equal(slimmed.recompressed, 0);
  for (const [name, bytes] of before) assert.deepEqual(fs.readFileSync(path.join(assets, name)), bytes, name);
});

test('the slots Wing held while the pictures were slimmed name the JPEGs, as the files do', async t => {
  const dir = game(t);
  fs.writeFileSync(path.join(dir, 'assets', 'bg.png'), picture(700, 400));
  // An edit's slots, read from the agent's copy before the pictures were slimmed, as Wing writes them to slots.json.
  const held = [
    { id: 'bg', kind: 'sprite2d', file: 'assets/bg.png', url: '/games-live/demo/assets/bg.png' },
    { id: 'town', kind: 'sprite2d', file: 'assets/town-bg.png', url: '/games-live/demo/assets/town-bg.png' }
  ];
  const slimmed = await slimPictures(dir, async () => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(100)]), {
    lossless: false
  });
  assert.deepEqual(slimmed.jpegs, ['bg']);
  const named = namingJpegs(held, slimmed.jpegs);
  assert.deepEqual(named[0], { ...held[0], file: 'assets/bg.jpg', url: '/games-live/demo/assets/bg.jpg' });
  // A picture whose name only ends the same way keeps its name, and every slot names a file that is there.
  assert.deepEqual(named[1], held[1]);
  for (const slot of named) assert.ok(fs.existsSync(path.join(dir, slot.file)), slot.file);
  // Nothing slimmed leaves what was held as it was.
  assert.equal(namingJpegs(held, []), held);
});

test('a PNG written again without loss drops an alpha channel opaque everywhere', () => {
  const png = picture(20, 10);
  const smaller = recompressedPng(png);
  assert.equal(smaller[25], 2, 'an opaque picture is stored as RGB');
  assert.ok(Buffer.from(decodePngToRgba(smaller).rgba).equals(Buffer.from(decodePngToRgba(png).rgba)));
});
