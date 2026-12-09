// SPDX-License-Identifier: Apache-2.0
// PNG and ZIP codecs of MotionForge. Every input is built here: hand-assembled PNG chunks and ZIP records, with
// the expected pixels and contents stated independently of the code under test.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { deflateRawSync, deflateSync, inflateSync } from 'node:zlib';
import { crc32, decodePng, encodePng, PNG_MAX_DIMENSION, PNG_MAX_PIXELS } from '../../tools/motionforge/lib/png.mjs';
import { readZip, writeZip, ZIP_DEFAULT_MAX_ENTRIES } from '../../tools/motionforge/lib/zip.mjs';

const utf8 = new TextEncoder();

/** A deterministic xorshift32 generator of unsigned 32-bit values. */
function generator(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state;
  };
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const be32 = value => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const le16 = value => [value & 255, (value >>> 8) & 255];
const le32 = value => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];

// ---------------------------------------------------------------------------------------------------------------
// PNG assembly, written from the specification for these tests.

const PNG_SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const ADAM7_PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2]
];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function pngChunk(type, data = new Uint8Array(0), { badCrc = false } = {}) {
  const body = concat([Uint8Array.from(type, c => c.charCodeAt(0)), data]);
  const crc = (crc32(body) ^ (badCrc ? 1 : 0)) >>> 0;
  return concat([Uint8Array.from(be32(data.length)), body, Uint8Array.from(be32(crc))]);
}

function ihdr(width, height, depth, colorType, interlace = 0) {
  return pngChunk('IHDR', Uint8Array.from([...be32(width), ...be32(height), depth, colorType, 0, 0, interlace]));
}

function packRow(pixels, depth) {
  const values = pixels.flat();
  if (depth === 16) return Uint8Array.from(values.flatMap(v => [v >> 8, v & 255]));
  if (depth === 8) return Uint8Array.from(values);
  const out = new Uint8Array(Math.ceil((values.length * depth) / 8));
  values.forEach((v, i) => {
    const bit = i * depth;
    out[bit >> 3] |= v << (8 - depth - (bit % 8));
  });
  return out;
}

function testPaeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function filterRow(type, row, prior, bpp) {
  const out = new Uint8Array(row.length);
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prior ? prior[i] : 0;
    const c = prior && i >= bpp ? prior[i - bpp] : 0;
    const predictor = [0, a, b, Math.floor((a + b) / 2), testPaeth(a, b, c)][type];
    out[i] = (row[i] - predictor) & 255;
  }
  return out;
}

/** Packs and filters the rows of one (sub)image; `filterFor(rowIndex)` picks each row's filter. */
function scanlines(rows, depth, channels, filterFor, firstRow = 0) {
  const bpp = Math.max(1, (depth * channels) >> 3);
  const parts = [];
  let prior = null;
  rows.forEach((row, y) => {
    const packed = packRow(row, depth);
    const type = filterFor(firstRow + y);
    parts.push(Uint8Array.of(type), filterRow(type, packed, prior, bpp));
    prior = packed;
  });
  return parts;
}

/** Splits a zlib stream into `count` IDAT chunks (some may be empty). */
function idatChunks(stream, count) {
  const chunks = [];
  for (let i = 0; i < count; i++) {
    const from = Math.floor((stream.length * i) / count);
    const to = Math.floor((stream.length * (i + 1)) / count);
    chunks.push(pngChunk('IDAT', stream.subarray(from, to)));
  }
  return chunks;
}

function scale(value, depth) {
  return Math.round((value * 255) / (2 ** depth - 1));
}

/** The RGBA8 pixel the specification defines for one sample tuple. */
function expectedPixel(pixel, { colorType, depth, palette, trns }) {
  switch (colorType) {
    case 0: {
      const grey = scale(pixel[0], depth);
      return [grey, grey, grey, trns !== undefined && pixel[0] === trns[0] ? 0 : 255];
    }
    case 2: {
      const keyed = trns !== undefined && pixel.every((v, i) => v === trns[i]);
      return [scale(pixel[0], depth), scale(pixel[1], depth), scale(pixel[2], depth), keyed ? 0 : 255];
    }
    case 3:
      return [...palette[pixel[0]], trns?.[pixel[0]] ?? 255];
    case 4: {
      const grey = scale(pixel[0], depth);
      return [grey, grey, grey, scale(pixel[1], depth)];
    }
    default:
      return pixel.map(v => scale(v, depth));
  }
}

/**
 * Builds a PNG and its expected RGBA8 pixels from random samples.
 * `trns` is the tRNS content as sample values (grey: [v], RGB: [r, g, b], palette: alpha per entry).
 */
function buildPng({
  width,
  height,
  colorType,
  depth,
  interlace = 0,
  paletteSize = 0,
  trns,
  filterFor = y => y % 5,
  seed = 1,
  idatCount = 3,
  before = [],
  after = []
}) {
  const next = generator(seed);
  const channels = CHANNELS[colorType];
  const palette = [];
  for (let i = 0; i < paletteSize; i++) palette.push([next() & 255, next() & 255, next() & 255]);
  const max = 2 ** depth;
  const pixels = [];
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) {
      let pixel;
      if (colorType === 3) pixel = [next() % paletteSize];
      else pixel = Array.from({ length: channels }, () => next() % max);
      // Place the colour key on every third pixel so keyed transparency is exercised.
      if (trns !== undefined && (colorType === 0 || colorType === 2) && (x + y) % 3 === 0) pixel = [...trns];
      row.push(pixel);
    }
    pixels.push(row);
  }
  let parts = [];
  if (interlace) {
    let rowIndex = 0;
    for (const [x0, y0, dx, dy] of ADAM7_PASSES) {
      const sub = [];
      for (let y = y0; y < height; y += dy) {
        const row = [];
        for (let x = x0; x < width; x += dx) row.push(pixels[y][x]);
        if (row.length > 0) sub.push(row);
      }
      if (sub.length === 0) continue;
      parts = parts.concat(scanlines(sub, depth, channels, filterFor, rowIndex));
      rowIndex += sub.length;
    }
  } else {
    parts = scanlines(pixels, depth, channels, filterFor);
  }
  const chunks = [ihdr(width, height, depth, colorType, interlace), ...before];
  if (colorType === 3) chunks.push(pngChunk('PLTE', Uint8Array.from(palette.flat())));
  if (trns !== undefined) {
    const body = colorType === 3 ? trns : trns.flatMap(v => [v >> 8, v & 255]);
    chunks.push(pngChunk('tRNS', Uint8Array.from(body)));
  }
  chunks.push(...idatChunks(deflateSync(concat(parts)), idatCount), ...after, pngChunk('IEND'));
  const expected = new Uint8Array(width * height * 4);
  const model = { colorType, depth, palette, trns };
  pixels.forEach((row, y) => row.forEach((pixel, x) => expected.set(expectedPixel(pixel, model), (y * width + x) * 4)));
  return { bytes: concat([PNG_SIGNATURE, ...chunks]), expected, pixels };
}

function checkDecodes(spec) {
  const { bytes, expected } = buildPng(spec);
  const image = decodePng(bytes);
  assert.equal(image.width, spec.width);
  assert.equal(image.height, spec.height);
  assert.deepEqual(image.data, expected);
}

/** Lists the chunk types of a PNG file. */
function chunkTypes(bytes) {
  const types = [];
  let at = 8;
  while (at < bytes.length) {
    const length = ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    types.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)));
    at += 12 + length;
  }
  return types;
}

function randomImage(width, height, seed) {
  const next = generator(seed);
  return { width, height, data: Uint8Array.from({ length: width * height * 4 }, () => next() & 255) };
}

describe('crc32', () => {
  test('matches the standard check value and continues a running checksum', () => {
    assert.equal(crc32(utf8.encode('123456789')), 0xcbf43926);
    assert.equal(crc32(new Uint8Array(0)), 0);
    assert.equal(crc32(utf8.encode('56789'), crc32(utf8.encode('1234'))), 0xcbf43926);
    assert.throws(() => crc32('123'), TypeError);
  });
});

describe('encodePng', () => {
  test('round-trips random RGBA images of odd sizes', () => {
    for (const [width, height, seed] of [
      [1, 1, 11],
      [3, 7, 12],
      [33, 17, 13]
    ]) {
      const image = randomImage(width, height, seed);
      const decoded = decodePng(encodePng(image));
      assert.equal(decoded.width, width);
      assert.equal(decoded.height, height);
      assert.deepEqual(decoded.data, image.data);
    }
  });

  test('writes exactly IHDR, one IDAT and IEND, and the same bytes every time', () => {
    const image = randomImage(9, 5, 21);
    const first = encodePng(image);
    assert.deepEqual(chunkTypes(first), ['IHDR', 'IDAT', 'IEND']);
    assert.deepEqual([...first.subarray(16, 29)], [0, 0, 0, 9, 0, 0, 0, 5, 8, 6, 0, 0, 0]);
    assert.deepEqual(encodePng({ ...image, data: image.data.slice() }), first);
  });

  test('chooses each row filter by the smallest sum of absolute filtered bytes, lowest type on ties', () => {
    const width = 16;
    const height = 4;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) data.set([x * 8, x * 8, x * 8, 255], (y * width + x) * 4);
    }
    const png = encodePng({ width, height, data });
    const idatLength = (png[33] << 24) | (png[34] << 16) | (png[35] << 8) | png[36];
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    const filters = Array.from({ length: height }, (_, y) => raw[y * (width * 4 + 1)]);
    // Row 0: Sub and Paeth tie (Paeth falls back to the left neighbour); Sub wins. Later rows: Up gives zeros.
    assert.deepEqual(filters, [1, 2, 2, 2]);
    assert.deepEqual(decodePng(png).data, data);
  });

  test('accepts a Uint8ClampedArray and refuses malformed input', () => {
    const clamped = new Uint8ClampedArray([1, 2, 3, 4]);
    assert.deepEqual(decodePng(encodePng({ width: 1, height: 1, data: clamped })).data, Uint8Array.of(1, 2, 3, 4));
    assert.throws(() => encodePng({ width: 2, height: 1, data: new Uint8Array(4) }), RangeError);
    assert.throws(() => encodePng({ width: 1.5, height: 1, data: new Uint8Array(4) }), TypeError);
    assert.throws(() => encodePng({ width: 0, height: 1, data: new Uint8Array(0) }), RangeError);
    assert.throws(() => encodePng({ width: 1, height: 1, data: [1, 2, 3, 4] }), TypeError);
    assert.throws(() => encodePng(null), TypeError);
  });
});

describe('decodePng', () => {
  test('greyscale at 1, 2, 4, 8 and 16 bits', () => {
    for (const depth of [1, 2, 4, 8, 16]) checkDecodes({ width: 13, height: 5, colorType: 0, depth, seed: depth });
  });

  test('greyscale with alpha at 8 and 16 bits', () => {
    for (const depth of [8, 16]) checkDecodes({ width: 7, height: 6, colorType: 4, depth, seed: 40 + depth });
  });

  test('RGB and RGBA at 8 and 16 bits', () => {
    for (const depth of [8, 16]) {
      checkDecodes({ width: 11, height: 4, colorType: 2, depth, seed: 50 + depth });
      checkDecodes({ width: 5, height: 9, colorType: 6, depth, seed: 60 + depth });
    }
  });

  test('16-bit samples round to the nearest 8-bit value', () => {
    // round(v / 257): 128 -> 0.498, 129 -> 0.502, 385 -> 1.498, 386 -> 1.502, 65406 -> 254.498, 65407 -> 254.502.
    const samples = [0, 128, 129, 257, 385, 386, 32767, 65406, 65407, 65535];
    const raw = concat([
      Uint8Array.of(0),
      packRow(
        samples.map(v => [v]),
        16
      )
    ]);
    const png = concat([
      PNG_SIGNATURE,
      ihdr(samples.length, 1, 16, 0),
      pngChunk('IDAT', deflateSync(raw)),
      pngChunk('IEND')
    ]);
    const grey = [];
    const { data } = decodePng(png);
    for (let i = 0; i < samples.length; i++) grey.push(data[i * 4]);
    assert.deepEqual(grey, [0, 0, 1, 1, 1, 2, 127, 254, 255, 255]);
  });

  test('palette images at 1, 2, 4 and 8 bits, with and without tRNS', () => {
    for (const depth of [1, 2, 4, 8]) {
      const paletteSize = depth === 8 ? 200 : 2 ** depth;
      checkDecodes({ width: 9, height: 7, colorType: 3, depth, paletteSize, seed: 70 + depth });
      // A tRNS shorter than the palette leaves the remaining entries opaque.
      const trns = Array.from({ length: Math.max(1, paletteSize >> 1) }, (_, i) => (i * 37) & 255);
      checkDecodes({ width: 9, height: 7, colorType: 3, depth, paletteSize, trns, seed: 80 + depth });
    }
  });

  test('tRNS colour keys for greyscale and RGB, compared at full sample precision', () => {
    checkDecodes({ width: 10, height: 4, colorType: 0, depth: 2, trns: [2], seed: 90 });
    checkDecodes({ width: 10, height: 4, colorType: 0, depth: 8, trns: [77], seed: 91 });
    checkDecodes({ width: 10, height: 4, colorType: 0, depth: 16, trns: [0x1234], seed: 92 });
    checkDecodes({ width: 10, height: 4, colorType: 2, depth: 8, trns: [10, 20, 30], seed: 93 });
    checkDecodes({ width: 10, height: 4, colorType: 2, depth: 16, trns: [0x1234, 0x5678, 0x9abc], seed: 94 });
    // A 16-bit pixel that differs from the key only in a low byte stays opaque.
    const trns = [0x1234, 0x5678, 0x9abc];
    const raw = concat([Uint8Array.of(0), packRow([[0x1235, 0x5678, 0x9abc], trns], 16)]);
    const png = concat([
      PNG_SIGNATURE,
      ihdr(2, 1, 16, 2),
      pngChunk('tRNS', Uint8Array.from(trns.flatMap(v => [v >> 8, v & 255]))),
      pngChunk('IDAT', deflateSync(raw)),
      pngChunk('IEND')
    ]);
    const { data } = decodePng(png);
    assert.equal(data[3], 255);
    assert.equal(data[7], 0);
    assert.deepEqual([...data.subarray(0, 3)], [18, 86, 154]);
  });

  test('Adam7 interlacing for several colour types and sizes, including empty passes', () => {
    checkDecodes({ width: 13, height: 11, colorType: 0, depth: 1, interlace: 1, seed: 100 });
    checkDecodes({ width: 9, height: 10, colorType: 3, depth: 4, paletteSize: 16, trns: [0, 128, 255], interlace: 1 });
    checkDecodes({ width: 17, height: 9, colorType: 2, depth: 16, interlace: 1, seed: 101 });
    checkDecodes({ width: 5, height: 5, colorType: 4, depth: 8, interlace: 1, seed: 102 });
    for (const [width, height] of [
      [1, 1],
      [3, 2],
      [8, 8],
      [2, 9]
    ]) {
      checkDecodes({ width, height, colorType: 6, depth: 8, interlace: 1, seed: 103 + width });
    }
  });

  test('each filter type on its own, for whole-byte and sub-byte pixels', () => {
    for (let filter = 0; filter < 5; filter++) {
      checkDecodes({ width: 12, height: 6, colorType: 6, depth: 8, filterFor: () => filter, seed: 110 + filter });
      checkDecodes({ width: 12, height: 6, colorType: 0, depth: 2, filterFor: () => filter, seed: 120 + filter });
      checkDecodes({ width: 6, height: 4, colorType: 2, depth: 16, filterFor: () => filter, seed: 130 + filter });
    }
  });

  test('image data in one or many IDAT chunks, including an empty one', () => {
    for (const idatCount of [1, 2, 7]) checkDecodes({ width: 20, height: 6, colorType: 6, depth: 8, idatCount });
    const { bytes, expected } = buildPng({ width: 4, height: 4, colorType: 2, depth: 8, idatCount: 1 });
    const at = bytes.length - 12;
    const withEmpty = concat([bytes.subarray(0, 33), pngChunk('IDAT'), bytes.subarray(33, at), pngChunk('IEND')]);
    assert.deepEqual(decodePng(withEmpty).data, expected);
  });

  test('ignores ancillary chunks, including unknown ones, before and after the image data', () => {
    checkDecodes({
      width: 6,
      height: 3,
      colorType: 3,
      depth: 8,
      paletteSize: 9,
      before: [pngChunk('gAMA', Uint8Array.from(be32(45455))), pngChunk('mfTs', utf8.encode('private'))],
      after: [pngChunk('tEXt', utf8.encode('Comment\0after the image'))]
    });
    // A suggested palette in an RGB image is ignored too.
    checkDecodes({ width: 3, height: 3, colorType: 2, depth: 8, before: [pngChunk('PLTE', Uint8Array.of(1, 2, 3))] });
  });

  test('refuses a missing signature, a CRC mismatch and truncated files', () => {
    const { bytes } = buildPng({ width: 5, height: 5, colorType: 6, depth: 8 });
    assert.throws(() => decodePng(bytes.subarray(1)), /signature/);
    assert.throws(() => decodePng([...bytes]), TypeError);
    const badHeaderCrc = bytes.slice();
    badHeaderCrc[29] ^= 0xff;
    assert.throws(() => decodePng(badHeaderCrc), /CRC mismatch in the IHDR chunk/);
    const badDataByte = bytes.slice();
    badDataByte[45] ^= 0x01;
    assert.throws(() => decodePng(badDataByte), /CRC mismatch in the IDAT chunk/);
    for (let length = 0; length < bytes.length; length++) {
      assert.throws(() => decodePng(bytes.subarray(0, length)), Error, `truncated to ${length} bytes`);
    }
    assert.throws(() => decodePng(concat([bytes, Uint8Array.of(0)])), /follow IEND/);
  });

  test('refuses truncated, excess and malformed image data even with valid CRCs', () => {
    const rows = concat([Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8), Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8)]);
    const png = stream => concat([PNG_SIGNATURE, ihdr(2, 2, 8, 6), pngChunk('IDAT', stream), pngChunk('IEND')]);
    assert.deepEqual(decodePng(png(deflateSync(rows))).data.length, 16);
    const full = deflateSync(rows);
    assert.throws(() => decodePng(png(full.subarray(0, full.length - 6))), /does not inflate/);
    assert.throws(() => decodePng(png(deflateSync(rows.subarray(0, 9)))), /inflates to 9 bytes/);
    assert.throws(() => decodePng(png(deflateSync(concat([rows, rows])))), /more than the 18 bytes/);
    const badFilter = rows.slice();
    badFilter[9] = 5;
    assert.throws(() => decodePng(png(deflateSync(badFilter))), /unknown filter type 5/);
    assert.throws(() => decodePng(png(utf8.encode('not zlib'))), /does not inflate/);
  });

  test('refuses empty and oversized dimensions before allocating', () => {
    const data = pngChunk('IDAT', deflateSync(Uint8Array.of(0, 0)));
    const sized = (width, height) => concat([PNG_SIGNATURE, ihdr(width, height, 8, 0), data, pngChunk('IEND')]);
    assert.equal(PNG_MAX_DIMENSION, 16384);
    assert.equal(PNG_MAX_PIXELS, 64 * 1024 * 1024);
    for (const [width, height] of [
      [0, 1],
      [1, 0],
      [16385, 1],
      [1, 16385],
      [8193, 8193],
      [16384, 16384],
      [0xffffffff, 0xffffffff]
    ]) {
      assert.throws(() => decodePng(sized(width, height)), RangeError, `${width}x${height}`);
    }
  });

  test('refuses invalid headers, misplaced chunks and unknown critical chunks', () => {
    const { bytes: rgba } = buildPng({ width: 2, height: 2, colorType: 6, depth: 8, idatCount: 1 });
    const header = rgba.subarray(8, 33);
    const idat = rgba.subarray(33, rgba.length - 12);
    const end = pngChunk('IEND');
    const file = (...chunks) => concat([PNG_SIGNATURE, ...chunks]);
    assert.deepEqual(decodePng(file(header, idat, end)).width, 2);
    assert.throws(() => decodePng(file(header, pngChunk('COOL'), idat, end)), /unknown critical chunk COOL/);
    assert.throws(() => decodePng(file(idat, header, idat, end)), /first chunk is IDAT/);
    assert.throws(() => decodePng(file(header, header, idat, end)), /duplicate IHDR/);
    assert.throws(() => decodePng(file(header, idat)), /before IEND/);
    assert.throws(() => decodePng(file(header, end)), /no IDAT/);
    assert.throws(() => decodePng(file(header, idat, pngChunk('tEXt', utf8.encode('a\0b')), idat, end)), /consecutive/);
    const keyed = file(header, pngChunk('tRNS', Uint8Array.of(0, 0)), idat, end);
    assert.throws(() => decodePng(keyed), /does not allow a tRNS/);
    assert.throws(() => decodePng(file(header, idat, pngChunk('IEND', Uint8Array.of(0)))), /not empty/);
    assert.throws(() => decodePng(file(header, pngChunk('IDAT', Uint8Array.of(0), { badCrc: true }), end)), /CRC/);
    const badType = file(header, idat, end);
    badType[37] = 0x31;
    assert.throws(() => decodePng(badType), /invalid chunk type/);
    assert.throws(() => decodePng(file(ihdr(2, 2, 4, 2), idat, end)), /bit depth 4 is not allowed/);
    assert.throws(() => decodePng(file(ihdr(2, 2, 8, 5), idat, end)), /unknown colour type 5/);
    assert.throws(() => decodePng(file(ihdr(2, 2, 8, 6, 2), idat, end)), /unknown interlace method/);

    const greyData = pngChunk('IDAT', deflateSync(Uint8Array.of(0, 0)));
    const grey = file(ihdr(1, 1, 8, 0), pngChunk('PLTE', Uint8Array.of(0, 0, 0)), greyData, end);
    assert.throws(() => decodePng(grey), /does not allow a PLTE/);
    const indexData = pngChunk('IDAT', deflateSync(Uint8Array.of(0, 0, 5)));
    const indexed = (...chunks) => file(ihdr(2, 1, 8, 3), ...chunks, indexData, end);
    const plte = pngChunk('PLTE', Uint8Array.of(1, 2, 3, 4, 5, 6));
    assert.throws(() => decodePng(indexed()), /no PLTE/);
    assert.throws(() => decodePng(indexed(plte)), /palette index 5 has no palette entry/);
    assert.throws(() => decodePng(indexed(pngChunk('tRNS', Uint8Array.of(0)), plte)), /tRNS precedes PLTE/);
    assert.throws(() => decodePng(indexed(plte, pngChunk('tRNS', Uint8Array.of(0, 0, 0)))), /3 alpha values for 2/);
    assert.throws(() => decodePng(indexed(pngChunk('PLTE', Uint8Array.of(1, 2)))), /PLTE holds 2 bytes/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// ZIP assembly, written from the APPNOTE for these tests: an independent path to archives the reader must accept
// or refuse.

/**
 * Assembles a ZIP archive record by record. Each file: { name (string or bytes), data, method = 0, body (stored
 * bytes, default data), flags = 0, crc, size, compressedSize, extra, localName (default name) }.
 */
function assembleZip(files, options = {}) {
  const { comment = new Uint8Array(0), count, beforeEnd = [], directorySize, directoryOffset } = options;
  const records = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = typeof file.name === 'string' ? utf8.encode(file.name) : file.name;
    const data = typeof file.data === 'string' ? utf8.encode(file.data) : file.data;
    const method = file.method ?? 0;
    const body = file.body ?? data;
    const flags = file.flags ?? 0;
    const crc = file.crc ?? crc32(data);
    const size = file.size ?? data.length;
    const compressedSize = file.compressedSize ?? body.length;
    const extra = file.extra ?? new Uint8Array(0);
    const localName = file.localName === undefined ? name : utf8.encode(file.localName);
    const descriptor = (flags & 8) !== 0;
    const local = Uint8Array.from([
      ...le32(0x04034b50),
      ...le16(20),
      ...le16(flags),
      ...le16(method),
      ...le16(0x6000),
      ...le16(0x5821),
      ...le32(descriptor ? 0 : crc),
      ...le32(descriptor ? 0 : compressedSize),
      ...le32(descriptor ? 0 : size),
      ...le16(localName.length),
      ...le16(extra.length)
    ]);
    const trailer = descriptor
      ? Uint8Array.from([...le32(0x08074b50), ...le32(crc), ...le32(compressedSize), ...le32(size)])
      : new Uint8Array(0);
    records.push(local, localName, extra, body, trailer);
    central.push(
      Uint8Array.from([
        ...le32(0x02014b50),
        ...le16(0x031e),
        ...le16(20),
        ...le16(flags),
        ...le16(method),
        ...le16(0x6000),
        ...le16(0x5821),
        ...le32(crc),
        ...le32(compressedSize),
        ...le32(size),
        ...le16(name.length),
        ...le16(extra.length),
        ...le16(0),
        ...le16(0),
        ...le16(0),
        ...le32(0),
        ...le32(offset)
      ]),
      name,
      extra
    );
    offset += local.length + localName.length + extra.length + body.length + trailer.length;
  }
  const directory = concat(central);
  const entries = count ?? files.length;
  const end = Uint8Array.from([
    ...le32(0x06054b50),
    ...le16(0),
    ...le16(0),
    ...le16(entries),
    ...le16(entries),
    ...le32(directorySize ?? directory.length),
    ...le32(directoryOffset ?? offset),
    ...le16(comment.length)
  ]);
  return concat([...records, directory, ...beforeEnd, end, comment]);
}

function refusedZip(files, pattern, options) {
  assert.throws(() => readZip(assembleZip(files, options)), pattern);
}

const u16At = (bytes, at) => bytes[at] | (bytes[at + 1] << 8);
const u32At = (bytes, at) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

/** Lists the local headers of a written archive in order. */
function localHeaders(bytes) {
  const headers = [];
  let at = 0;
  while (u32At(bytes, at) === 0x04034b50) {
    const nameLength = u16At(bytes, at + 26);
    const extraLength = u16At(bytes, at + 28);
    const header = {
      offset: at,
      flags: u16At(bytes, at + 6),
      method: u16At(bytes, at + 8),
      time: u16At(bytes, at + 10),
      date: u16At(bytes, at + 12),
      compressedSize: u32At(bytes, at + 18),
      extraLength,
      name: new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength))
    };
    headers.push(header);
    at += 30 + nameLength + extraLength + header.compressedSize;
  }
  return headers;
}

describe('writeZip and readZip', () => {
  test('round-trip stored and deflated entries with non-ASCII names', () => {
    const random = generator(7);
    const noise = Uint8Array.from({ length: 4096 }, () => random() & 255);
    const text = 'bone root\n'.repeat(200);
    const entries = [
      { name: 'skeleton.json', data: text },
      { name: 'noise.bin', data: noise },
      { name: 'stored.txt', data: text, store: true },
      { name: '角色/骨骼.json', data: '{"名字":"龙"}' },
      { name: 'émoji 🎉/note.txt', data: utf8.encode('façade') },
      { name: 'folder/', data: new Uint8Array(0) },
      { name: 'empty.txt', data: '' }
    ];
    const archive = writeZip(entries);
    const files = readZip(archive);
    assert.deepEqual(
      [...files.keys()],
      ['skeleton.json', 'noise.bin', 'stored.txt', '角色/骨骼.json', 'émoji 🎉/note.txt', 'empty.txt']
    );
    assert.equal(new TextDecoder().decode(files.get('skeleton.json')), text);
    assert.deepEqual(files.get('noise.bin'), noise);
    assert.equal(new TextDecoder().decode(files.get('stored.txt')), text);
    assert.equal(new TextDecoder().decode(files.get('角色/骨骼.json')), '{"名字":"龙"}');
    assert.equal(new TextDecoder().decode(files.get('émoji 🎉/note.txt')), 'façade');
    assert.equal(files.get('empty.txt').length, 0);
    const methods = Object.fromEntries(localHeaders(archive).map(header => [header.name, header.method]));
    // Compressible text deflates; noise, explicitly stored entries, directories and empty files are stored.
    assert.deepEqual(methods, {
      'skeleton.json': 8,
      'noise.bin': 0,
      'stored.txt': 0,
      '角色/骨骼.json': 0,
      'émoji 🎉/note.txt': 0,
      'folder/': 0,
      'empty.txt': 0
    });
    for (const header of localHeaders(archive)) {
      assert.equal(header.flags, 0x0800, `UTF-8 flag on ${header.name}`);
      assert.equal(header.extraLength, 0);
      assert.equal(header.time, 0);
      assert.equal(header.date, 0x0021);
    }
    assert.deepEqual(readZip(writeZip([])), new Map());
  });

  test('an OpenRaster-shaped archive starts with a stored mimetype and is stable across writes', () => {
    const layer = encodePng(randomImage(4, 3, 99));
    const stack =
      '<?xml version="1.0" encoding="UTF-8"?>\n<image w="4" h="3"><stack><layer src="data/0.png"/></stack></image>\n';
    const entries = () => [
      { name: 'mimetype', data: 'image/openraster', store: true },
      { name: 'stack.xml', data: stack },
      { name: 'data/0.png', data: layer }
    ];
    const first = writeZip(entries());
    assert.deepEqual(writeZip(entries()), first);
    assert.equal(u32At(first, 0), 0x04034b50);
    assert.equal(u16At(first, 8), 0, 'mimetype is stored');
    assert.equal(u16At(first, 28), 0, 'mimetype has no extra field');
    assert.equal(new TextDecoder().decode(first.subarray(30, 38)), 'mimetype');
    assert.equal(new TextDecoder().decode(first.subarray(38, 54)), 'image/openraster');
    const files = readZip(first);
    assert.deepEqual([...files.keys()], ['mimetype', 'stack.xml', 'data/0.png']);
    assert.deepEqual(decodePng(files.get('data/0.png')), decodePng(layer));

    const dated = writeZip(entries(), { date: new Date(Date.UTC(2024, 4, 17, 13, 45, 31)) });
    assert.deepEqual(writeZip(entries(), { date: new Date(Date.UTC(2024, 4, 17, 13, 45, 31)) }), dated);
    const [header] = localHeaders(dated);
    assert.equal(header.date, (44 << 9) | (5 << 5) | 17);
    assert.equal(header.time, (13 << 11) | (45 << 5) | 15);
    assert.throws(() => writeZip(entries(), { date: new Date(Date.UTC(1979, 11, 31)) }), RangeError);
    assert.throws(() => writeZip(entries(), { date: new Date(Number.NaN) }), TypeError);
  });

  test('reads a hand-assembled archive with a comment, a data descriptor, extra fields and legacy names', () => {
    const deflated = utf8.encode('deflated '.repeat(30));
    const comment = concat([utf8.encode('PK'), Uint8Array.of(5, 6), utf8.encode(' a comment that holds a signature')]);
    const archive = assembleZip(
      [
        { name: 'plain.txt', data: 'stored text' },
        { name: 'packed.txt', data: deflated, method: 8, body: deflateRawSync(deflated) },
        { name: 'streamed.bin', data: Uint8Array.of(1, 2, 3), flags: 8 },
        { name: 'extra.txt', data: 'x', extra: Uint8Array.from([...le16(0x5455), ...le16(1), 0]) },
        { name: Uint8Array.of(0x63, 0x61, 0x66, 0x82), data: 'cp437' },
        { name: utf8.encode('ü.txt'), data: 'utf-8 without the flag' },
        { name: 'dir/', data: new Uint8Array(0) }
      ],
      { comment }
    );
    const files = readZip(archive);
    assert.deepEqual([...files.keys()], ['plain.txt', 'packed.txt', 'streamed.bin', 'extra.txt', 'café', 'ü.txt']);
    assert.equal(new TextDecoder().decode(files.get('plain.txt')), 'stored text');
    assert.deepEqual(files.get('packed.txt'), deflated);
    assert.deepEqual(files.get('streamed.bin'), Uint8Array.of(1, 2, 3));
    assert.equal(new TextDecoder().decode(files.get('café')), 'cp437');
    // The returned contents do not alias the archive.
    files.get('plain.txt')[0] = 0;
    assert.equal(new TextDecoder().decode(readZip(archive).get('plain.txt')), 'stored text');
  });

  test('refuses unsafe, duplicate and malformed names when reading and writing', () => {
    const unsafe = ['../evil.txt', 'a/../../b', '..', '/etc/passwd', 'C:/x.txt', 'c:x', 'a\\b.txt', '', 'a\u0000b'];
    for (const name of unsafe) {
      assert.throws(() => readZip(assembleZip([{ name, data: 'x' }])), /entry name/, JSON.stringify(name));
      assert.throws(() => writeZip([{ name, data: 'x' }]), /entry name/, JSON.stringify(name));
    }
    assert.throws(
      () =>
        readZip(
          assembleZip([
            { name: 'a', data: 'x' },
            { name: 'a', data: 'y' }
          ])
        ),
      /duplicate/
    );
    assert.throws(
      () =>
        writeZip([
          { name: 'a', data: 'x' },
          { name: 'a', data: 'y' }
        ]),
      /duplicate/
    );
    assert.throws(() => writeZip([{ name: 'bad\ud800', data: 'x' }]), /well-formed/);
    assert.throws(() => writeZip([{ name: 'dir/', data: 'x' }]), /holds data/);
    assert.throws(() => writeZip([{ name: 'a', data: [1] }]), TypeError);
    assert.throws(() => writeZip([{ data: 'x' }]), TypeError);
    assert.throws(() => writeZip('a'), TypeError);
    refusedZip([{ name: Uint8Array.of(0xff), data: 'x', flags: 0x0800 }], /not valid UTF-8/);
  });

  test('refuses bad CRCs, size mismatches and inconsistent local headers', () => {
    const archive = writeZip([{ name: 'a.txt', data: 'hello world', store: true }]);
    const corrupt = archive.slice();
    corrupt[30 + 5] ^= 0x20;
    assert.throws(() => readZip(corrupt), /CRC mismatch in "a.txt"/);
    assert.throws(() => readZip(assembleZip([{ name: 'a', data: 'abc', crc: 1 }])), /disagrees|CRC mismatch/);
    const deflated = utf8.encode('z'.repeat(1000));
    const body = deflateRawSync(deflated);
    refusedZip([{ name: 'a', data: deflated, method: 8, body, size: 999 }], /does not inflate/);
    refusedZip([{ name: 'a', data: deflated, method: 8, body, size: 1001 }], /holds 1000 bytes/);
    assert.throws(() => readZip(assembleZip([{ name: 'a', data: 'abc', size: 4 }])), /different stored and file sizes/);
    refusedZip([{ name: 'a', data: 'abc', method: 8, body: utf8.encode('???') }], /does not inflate/);
    const renamed = archive.slice();
    renamed[30] = 0x62;
    assert.throws(() => readZip(renamed), /disagrees with the central directory/);
    // A local name that only extends the central name, or a different local method, disagrees too.
    refusedZip([{ name: 'a', localName: 'ab', data: 'abc' }], /disagrees with the central directory/);
    const methodChanged = writeZip([{ name: 'a.txt', data: 'hello world', store: true }]);
    methodChanged[8] = 8;
    assert.throws(() => readZip(methodChanged), /disagrees with the central directory/);
  });

  test('refuses ZIP64, encryption, unsupported methods and archives that are not ZIP files', () => {
    const one = [{ name: 'a', data: 'x' }];
    assert.throws(() => readZip(assembleZip(one, { count: 0xffff })), /ZIP64/);
    refusedZip([{ name: 'a', data: 'x', size: 0xffffffff, compressedSize: 0xffffffff }], /ZIP64/);
    const zip64Record = Uint8Array.from([...le32(0x06064b50), ...new Array(52).fill(0)]);
    const locator = Uint8Array.from([...le32(0x07064b50), ...le32(0), ...le32(0), ...le32(0), ...le32(1)]);
    assert.throws(() => readZip(assembleZip(one, { beforeEnd: [zip64Record, locator] })), /ZIP64/);
    assert.throws(() => readZip(assembleZip([{ name: 'a', data: 'x', flags: 1 }])), /encrypted/);
    assert.throws(() => readZip(assembleZip([{ name: 'a', data: 'x', flags: 0x40 }])), /encrypted/);
    refusedZip([{ name: 'a', data: 'x', method: 12 }], /unsupported compression method 12/);
    assert.throws(() => readZip(utf8.encode('not a zip archive at all, just text')), /end-of-central-directory/);
    assert.throws(() => readZip(new Uint8Array(0)), /end-of-central-directory/);
    assert.throws(() => readZip([1, 2]), TypeError);
    const archive = writeZip([
      { name: 'a.txt', data: 'hello' },
      { name: 'b.txt', data: 'world' }
    ]);
    for (let length = 0; length < archive.length; length++) {
      assert.throws(() => readZip(archive.subarray(0, length)), Error, `truncated to ${length} bytes`);
    }
    assert.throws(() => readZip(assembleZip(one, { directoryOffset: 1000 })), /outside the archive/);
    refusedZip(one, /central directory entry 0 is malformed/, { directorySize: 10, directoryOffset: 0 });
  });

  test('bounds the entry count and the declared uncompressed size before inflating', () => {
    const three = [1, 2, 3].map(i => ({ name: `f${i}.txt`, data: 'x'.repeat(40) }));
    assert.equal(readZip(writeZip(three), { maxEntries: 3 }).size, 3);
    assert.throws(() => readZip(writeZip(three), { maxEntries: 2 }), RangeError);
    assert.equal(ZIP_DEFAULT_MAX_ENTRIES, 10000);
    assert.throws(() => readZip(assembleZip([{ name: 'a', data: 'x' }], { count: 10001 })), RangeError);
    assert.equal(readZip(writeZip(three), { maxTotalBytes: 120 }).size, 3);
    assert.throws(() => readZip(writeZip(three), { maxTotalBytes: 119 }), RangeError);
    // A small deflated entry that declares a large size is refused before it is inflated.
    const zeros = new Uint8Array(1 << 20);
    const bomb = assembleZip([{ name: 'zeros', data: zeros, method: 8, body: deflateRawSync(zeros) }]);
    assert.ok(bomb.length < 2048);
    assert.throws(() => readZip(bomb, { maxTotalBytes: 1000 }), RangeError);
    assert.equal(readZip(bomb).get('zeros').length, 1 << 20);
    // An entry that declares a small size but inflates to more is refused once the declared size is reached.
    const understated = assembleZip([{ name: 'zeros', data: zeros, method: 8, body: deflateRawSync(zeros), size: 10 }]);
    assert.throws(() => readZip(understated), /does not inflate to its declared 10 bytes/);
    assert.throws(() => readZip(bomb, { maxTotalBytes: -1 }), TypeError);
  });
});
