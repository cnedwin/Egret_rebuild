// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { normalizeLegacyPng } from '../../tools/egret-migrate/legacy-assets.mjs';

const key = 'resource/old.png';
const hash = data => createHash('sha256').update(data).digest('hex');
const pixels = Buffer.from([31, 51, 103, 0, 35, 37, 46, 102, 240, 56, 32, 255]);
const png = PNG.sync.write({ width: 3, height: 1, data: pixels });
const header = png.subarray(0, 33);
const end = png.subarray(-12);
const image = png.subarray(33, -12);
function chunk(type, data) {
  const raw = Buffer.alloc(12 + data.length);
  raw.writeUInt32BE(data.length);
  raw.write(type, 4, 'latin1');
  data.copy(raw, 8);
  raw.writeUInt32BE(crc32(raw.subarray(4, -4)), raw.length - 4);
  return raw;
}
const withMetadata = (...metadata) => Buffer.concat([header, ...metadata, image, end]);
const icc = (data, label = 'sRGB', method = 0) =>
  chunk('iCCP', Buffer.concat([Buffer.from(label, 'latin1'), Buffer.from([0, method]), data]));
const srgb = intent => chunk('sRGB', Buffer.from([intent]));
const legacyCoordinates = [31269, 32899, 63999, 33001, 30000, 60000, 15000, 5999];
function chromaticity(values) {
  const data = Buffer.alloc(32);
  values.forEach((v, i) => data.writeUInt32BE(v, 4 * i));
  return chunk('cHRM', data);
}

function rejects(bytes, allowLegacySrgb = true) {
  const transforms = [];
  assert.throws(
    () => normalizeLegacyPng(bytes, key, { allowLegacySrgb, onIccTransform: r => transforms.push(r) }),
    error => {
      assert.equal(error.code, 'MIGRATE_RES_UNSUPPORTED');
      assert.equal(error.details.path, key);
      return true;
    }
  );
  assert.deepEqual(transforms, []);
}

test('PNG validation checks framing, all CRCs, boundaries, image data order and color placement before passthrough', () => {
  assert.equal(normalizeLegacyPng(png, key), png);
  const bad = Buffer.from(png);
  bad[30] ^= 1;
  const text = chunk('tEXt', Buffer.from('Name\0Tiny'));
  const badText = Buffer.from(text);
  badText[9] ^= 1;
  const data = image.subarray(8, -4);
  const pieces = [chunk('IDAT', data.subarray(0, 3)), chunk('IDAT', data.subarray(3))];
  const split = Buffer.concat([header, ...pieces, end]);
  assert.equal(normalizeLegacyPng(split, key), split);
  for (const bytes of [
    bad,
    ...[Buffer.alloc(12), Buffer.alloc(14), Buffer.from([5, ...pixels])].map(data =>
      Buffer.concat([header, chunk('IDAT', deflateSync(data)), end])
    ),
    withMetadata(badText),
    png.subarray(0, -12),
    png.subarray(0, 29),
    Buffer.concat([header, end]),
    Buffer.concat([png, end]),
    Buffer.concat([png, text]),
    Buffer.concat([header, header.subarray(8), image, end]),
    Buffer.concat([header, image, srgb(0), end]),
    Buffer.concat([header, pieces[0], text, pieces[1], end]),
    Buffer.concat([header, image, chunk('IEND', Buffer.from([0]))]),
    withMetadata(chunk('PLTE', Buffer.from([0, 1, 2])), srgb(0)),
    withMetadata(chunk('\xf4EXt', Buffer.alloc(1))),
    withMetadata(srgb(0), srgb(0)),
    withMetadata(chromaticity(legacyCoordinates), srgb(0))
  ])
    rejects(bytes);
});

test('caBX stays intact only for a displayable target PNG with one nonempty pre-image chunk', () => {
  const credential = chunk('caBX', Buffer.from('test payload'));
  const sample = withMetadata(credential, srgb(0));
  const original = Buffer.from(sample);
  assert.equal(normalizeLegacyPng(sample, key), sample);
  assert.deepEqual(sample, original);
  const rgb = PNG.sync.write({ width: 3, height: 1, data: pixels }, { colorType: 2, inputColorType: 6 });
  const taggedRgb = Buffer.concat([rgb.subarray(0, 33), srgb(1), credential, rgb.subarray(33)]);
  for (const engineVersion of ['7.2.6', '7.2.7', '7.3.0', '7.3.1', '7.3.2', '7.4.0', '7.5.0', '7.6.0', '7.7.0'])
    assert.equal(normalizeLegacyPng(taggedRgb, key, { engineVersion }), taggedRgb);
  for (const engineVersion of [
    '7.2.5',
    '7.2.6-beta.1',
    '7.2.7-beta.1',
    '7.3.0-beta.1',
    '7.3.1-beta.1',
    '7.3.2-beta.1',
    '7.4.0-beta.1',
    '7.5.0-beta.1',
    '7.4.1'
  ])
    assert.throws(() => normalizeLegacyPng(sample, key, { engineVersion }), { code: 'MIGRATE_RES_UNSUPPORTED' });

  const bad = Buffer.from(credential);
  bad[8] ^= 1;
  const gray = PNG.sync.write({ width: 3, height: 1, data: pixels }, { colorType: 0, inputColorType: 6 });
  const text = chunk('tEXt', Buffer.from('Name\0Tiny'));
  const empty = chunk('IDAT', Buffer.alloc(0));
  const limit = Array(1020).fill(empty);
  const many = Buffer.concat([header, credential, ...limit, image, end]);
  assert.equal(normalizeLegacyPng(many, key), many);
  const maximumPayload = 8 * 1024 * 1024 - png.length - 12;
  const full = withMetadata(chunk('caBX', Buffer.alloc(maximumPayload)));
  assert.equal(normalizeLegacyPng(full, key), full);
  const wide = PNG.sync.write({ width: 4097, height: 1, data: Buffer.alloc(4097 * 4) });
  for (const bytes of [
    withMetadata(bad),
    withMetadata(chunk('caBX', Buffer.alloc(0))),
    withMetadata(credential, credential),
    withMetadata(credential, text),
    withMetadata(text, credential),
    withMetadata(credential, srgb(5)),
    withMetadata(credential, chunk('caBY', Buffer.from('unknown'))),
    Buffer.concat([header, image, credential, end]),
    Buffer.concat([header, empty, credential, image, end]),
    Buffer.concat([gray.subarray(0, 33), credential, gray.subarray(33)]),
    Buffer.concat([header, credential, empty, ...limit, image, end]),
    Buffer.concat([wide.subarray(0, 33), credential, wide.subarray(33)]),
    withMetadata(chunk('caBX', Buffer.alloc(maximumPayload + 1)))
  ])
    rejects(bytes);
});

test('iCCP names are not authority and malformed or oversized metadata cannot opt into sRGB', () => {
  const unknown = Buffer.alloc(3144);
  unknown.writeUInt32BE(unknown.length);
  unknown.write('mntrRGB XYZ ', 12);
  unknown.write('acsp', 36);
  unknown.write('sRGB IEC61966-2.1', 144);
  const data = deflateSync(unknown);
  const normal = icc(data, 'Photoshop ICC profile');
  for (const label of ['', ' abc', 'abc ', 'a  b', 'a\0b', 'a\x7fb', 'a\xa0b', 'X'.repeat(80)])
    rejects(withMetadata(icc(data, label)));
  for (const value of [
    normal,
    icc(data, 'sRGB', 1),
    icc(Buffer.alloc(0)),
    chunk('iCCP', Buffer.from('no delimiter')),
    icc(data.subarray(0, -1)),
    icc(Buffer.concat([data, data])),
    icc(Buffer.concat([data, Buffer.from([0])])),
    icc(Buffer.alloc(65537)),
    icc(deflateSync(Buffer.alloc(65537)))
  ])
    rejects(withMetadata(value));
  unknown.write('GRAY', 16);
  rejects(withMetadata(icc(deflateSync(unknown))));
});

test('oversized or incomplete compressed raster data cannot be normalized, including interlaced input', () => {
  const ihdr = Buffer.from(header.subarray(16, 29));
  ihdr[12] = 1;
  const start = Buffer.concat([header.subarray(0, 8), chunk('IHDR', ihdr)]);
  // A 3x1 RGBA8 Adam7 image has three nonempty passes with one pixel and one filter byte each.
  const scanlines = Buffer.concat(
    [0, 2, 1].map(i => Buffer.concat([Buffer.from([0]), pixels.subarray(4 * i, 4 * i + 4)]))
  );
  const raster = data => Buffer.concat([start, chunk('IDAT', data), end]);
  const correct = deflateSync(scanlines);
  assert.deepEqual(PNG.sync.read(normalizeLegacyPng(raster(correct), key)).data, pixels);
  for (const compressed of [
    deflateSync(scanlines.subarray(1)),
    deflateSync(Buffer.concat([scanlines, Buffer.alloc(16)])),
    Buffer.concat([correct, correct]),
    Buffer.concat([correct, Buffer.from([0])])
  ])
    rejects(raster(compressed));
});

// The profile itself remains operator supplied. These checks admit no project data or binary fixtures.
test('known sRGB profiles retain intent, require explicit consent for legacy white points and attest exact bytes', {
  skip: !process.env.EGRET_MIGRATE_SRGB_ICC && 'Supply an original ICC sRGB v2/v4 or HP-Microsoft sRGB v2 profile.'
}, () => {
  const profile = fs.readFileSync(process.env.EGRET_MIGRATE_SRGB_ICC);
  const legacyProfile = profile.length === 3144;
  for (const renderingIntent of legacyProfile ? [0, 1] : [0]) {
    const raw = Buffer.from(profile);
    if (legacyProfile) raw.writeUInt32BE(renderingIntent, 64);
    const zipped = deflateSync(raw);
    const tag = icc(zipped, 'Photoshop ICC profile');
    const coordinates = legacyProfile ? legacyCoordinates : [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];
    const input = withMetadata(tag, chromaticity(coordinates));
    const original = Buffer.from(input);
    if (legacyProfile) {
      rejects(input, false);
      rejects(input, 'true');
      const invalidIntent = Buffer.from(raw);
      invalidIntent.writeUInt32LE(1, 64);
      rejects(withMetadata(icc(deflateSync(invalidIntent))));
      const wrongGamma = Buffer.alloc(4);
      wrongGamma.writeUInt32BE(45454);
      rejects(withMetadata(tag, chunk('gAMA', wrongGamma), chromaticity(legacyCoordinates)));
      assert.throws(
        () => normalizeLegacyPng(input, key),
        error =>
          error.code === 'MIGRATE_RES_UNSUPPORTED' &&
          error.details.profileSha256 === hash(raw) &&
          error.details.requiredOption === '--allow-legacy-srgb'
      );
    }
    const records = [];
    const output = normalizeLegacyPng(input, key, {
      allowLegacySrgb: legacyProfile,
      onIccTransform: r => records.push(r)
    });
    assert.deepEqual(input, original);
    assert.deepEqual(PNG.sync.read(output).data, pixels);
    assert.equal(normalizeLegacyPng(output, key), output);
    assert.deepEqual(output.subarray(33, 46), srgb(renderingIntent));
    assert.equal(output.includes(Buffer.from('iCCP')), false);
    assert.deepEqual(records, [
      {
        path: key,
        rule: 'png-icc-to-srgb',
        inputSha256: hash(input),
        outputSha256: hash(output),
        profileSha256: hash(raw),
        renderingIntent,
        legacyProfile
      }
    ]);
    const changed = Buffer.from(raw);
    changed[changed.length - 1] ^= 1;
    const invalid = Buffer.from(tag);
    invalid[invalid.length - 1] ^= 1;
    const declined = Buffer.from(image);
    declined[declined.length - 1] ^= 1;
    const gray = PNG.sync.write({ width: 3, height: 1, data: pixels }, { colorType: 0, inputColorType: 6 });
    for (const bytes of [
      withMetadata(icc(deflateSync(changed))),
      withMetadata(invalid),
      withMetadata(tag, tag),
      withMetadata(tag, srgb(renderingIntent)),
      withMetadata(tag, chromaticity([30000, ...coordinates.slice(1)])),
      withMetadata(tag, chunk('gAMA', Buffer.alloc(4))),
      withMetadata(icc(Buffer.concat([zipped, Buffer.from([0])]))),
      withMetadata(icc(zipped, ' bad')),
      withMetadata(icc(zipped, 'sRGB', 1)),
      Buffer.concat([header, image, tag, end]),
      Buffer.concat([header, tag, declined, end]),
      Buffer.concat([header, tag, chunk('IDAT', Buffer.concat([image.subarray(8, -4), Buffer.from([0])])), end]),
      Buffer.concat([gray.subarray(0, 33), tag, gray.subarray(33)])
    ])
      rejects(bytes);
  }
});
