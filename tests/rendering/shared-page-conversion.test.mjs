// SPDX-License-Identifier: Apache-2.0
// CPU UNIT of the conversion a Host makes of a page before it uploads it: bytes against the written rule, taken one
// texel at a time with no table and no short cut. It states bytes, not speed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageData2D, decodeSRGBByte } from '@egret/contracts';
import {
  copySharedPagePixels,
  copySharedPageRows,
  decodeSharedSRGB,
  encodeSharedSRGB,
  halveSharedPagePixels,
  sharedHalfPage2D,
  sharedPageLevels2D
} from '../../packages/engine/dist/rendering/sharedColor2D.js';

const code = value => Math.floor(255 * encodeSharedSRGB(value) + 0.5);
/** The highest code whose light is no more than an alpha: a premultiplied colour never passes it. */
const caps = Array.from({ length: 256 }, (_, alpha) => {
  let cap = 0;
  while (cap < 255 && decodeSharedSRGB((cap + 1) / 255) <= alpha / 255) cap++;
  return cap;
});
const rule = Array.from({ length: 256 }, (_, alpha) =>
  Array.from({ length: 256 }, (_, value) => Math.min(caps[alpha], code((alpha / 255) * decodeSharedSRGB(value / 255))))
);
/** The page and each smaller copy of it, written from the rule. */
function reference(pixels, width, height, levels) {
  const first = Uint8Array.from(pixels, (value, i) => (i % 4 === 3 ? value : rule[pixels[i | 3]][value])),
    chain = [{ width, height, bytes: first }];
  while (chain.length < levels) {
    const above = chain.at(-1),
      w = Math.max(1, above.width >> 1),
      h = Math.max(1, above.height >> 1),
      bytes = new Uint8Array(4 * w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const taps = [0, 1, 2, 3].map(
          i =>
            4 *
            (Math.min(2 * y + (i >> 1), above.height - 1) * above.width + Math.min(2 * x + (i & 1), above.width - 1))
        );
        const alpha = Math.floor(taps.reduce((sum, tap) => sum + above.bytes[tap + 3], 0) / 4 + 0.5),
          out = 4 * (y * w + x);
        for (let channel = 0; channel < 3; channel++) {
          const light = taps.reduce((sum, tap) => sum + decodeSRGBByte(above.bytes[tap + channel]), 0) / 4;
          bytes[out + channel] = Math.min(caps[alpha], code(light));
        }
        bytes[out + 3] = alpha;
      }
    chain.push({ width: w, height: h, bytes });
  }
  return Buffer.concat(chain.map(level => level.bytes));
}
/** Numbers that are the same in every run. */
function sequence(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 8) & 255;
  };
}
const alphas = {
  any: next => next(),
  opaque: () => 255,
  clear: () => 0,
  ends: next => (next() < 128 ? 0 : 255),
  'almost opaque': next => (next() < 250 ? 255 : next())
};

test('PC00 the bytes of an image held as data are uploaded as they are, whatever its alphas', () => {
  const next = sequence(7),
    pixels = Uint8Array.from({ length: 4 * 31 * 9 }, next),
    image = createImageData2D({ width: 31, height: 9, pixels });
  assert.deepEqual(copySharedPagePixels(image, undefined, 1, 'data'), pixels);
  assert.notDeepEqual(copySharedPagePixels(image), pixels);
  assert.throws(() => copySharedPagePixels(image, undefined, 2, 'data'), RangeError);
});

test('PC01 a converted page is the rule applied to each texel, whatever its alphas and its size', () => {
  for (const [name, alpha] of Object.entries(alphas))
    for (const [width, height] of [
      [1, 1],
      [1, 7],
      [9, 1],
      [33, 31],
      [64, 40]
    ]) {
      const next = sequence(width * 1009 + height),
        pixels = Uint8Array.from({ length: 4 * width * height }, (_, i) => (i % 4 === 3 ? alpha(next) : next())),
        image = createImageData2D({ width, height, pixels });
      for (const levels of new Set([1, sharedPageLevels2D(width, height)]))
        assert.deepEqual(
          Buffer.from(copySharedPagePixels(image, undefined, levels)),
          reference(pixels, width, height, levels),
          `${name} ${width}x${height} levels ${levels}`
        );
    }
});

test('PC02 every channel under every alpha is the rule, on its own and among others', () => {
  const pixels = new Uint8Array(4 * 65536);
  for (let i = 0; i < 65536; i++) pixels.set([i & 255, 255 - (i & 255), (i * 7) & 255, i >> 8], 4 * i);
  assert.deepEqual(
    Buffer.from(copySharedPagePixels(createImageData2D({ width: 256, height: 256, pixels }))),
    reference(pixels, 256, 256, 1)
  );
});

test('PC03 a mean of four texels of any codes is encoded as the rule encodes it', () => {
  // Each row of two by two texels holds one ordered choice of codes; two of them run over all pairs.
  const size = 512,
    pixels = new Uint8Array(4 * size * size).fill(255),
    next = sequence(7);
  for (let y = 0; y < size; y += 2)
    for (let x = 0; x < size; x += 2) {
      const at = (dx, dy) => 4 * ((y + dy) * size + x + dx);
      for (const [dx, dy, value] of [
        [0, 0, y >> 1],
        [1, 0, x >> 1],
        [0, 1, next()],
        [1, 1, next()]
      ])
        pixels.set([value, y >> 1, dx ? x >> 1 : value], at(dx, dy));
    }
  assert.deepEqual(
    Buffer.from(copySharedPagePixels(createImageData2D({ width: size, height: size, pixels }), undefined, 2)),
    reference(pixels, size, size, 2)
  );
});

test('PC04 the image a page is made from is left as it was', () => {
  const pixels = Uint8Array.from({ length: 64 }, (_, i) => (i * 37) & 255),
    before = pixels.slice(),
    image = createImageData2D({ width: 4, height: 4, pixels });
  const first = copySharedPagePixels(image);
  first.fill(9);
  assert.deepEqual(pixels, before);
  assert.deepEqual(Buffer.from(copySharedPagePixels(image)), reference(before, 4, 4, 1));
});

test('PC05 half of a page is its own first smaller copy, with the copies after it', () => {
  const width = 131,
    height = 130,
    next = sequence(3),
    pixels = Uint8Array.from({ length: 4 * width * height }, () => next()),
    image = createImageData2D({ width, height, pixels }),
    whole = 4 * width * height;
  const all = sharedPageLevels2D(width, height);
  for (const levels of [1, all]) {
    const half = sharedHalfPage2D(image, levels),
      bytes = halveSharedPagePixels(copySharedPagePixels(image, undefined, levels), width, height, levels);
    assert.deepEqual([half.width, half.height, half.levels], [65, 65, Math.max(1, levels - 1)]);
    assert.equal(bytes.byteLength, half.bytes);
    assert.deepEqual(Buffer.from(bytes), reference(pixels, width, height, Math.max(2, levels)).subarray(whole));
  }
  assert.equal(
    sharedHalfPage2D(createImageData2D({ width: 16, height: 16, pixels: new Uint8Array(1024) }), 1),
    undefined
  );
});

test('PC06 the memory of a conversion is charged and given back as it is held', () => {
  const image = createImageData2D({ width: 8, height: 8, pixels: new Uint8Array(256) }),
    diagnostics = {
      canonicalBytes: 0,
      scratchBytes: 0,
      highCanonicalBytes: 0,
      highScratchBytes: 0,
      highTemporaryBytes: 0,
      saturated: false
    };
  copySharedPagePixels(image, diagnostics);
  assert.deepEqual([diagnostics.canonicalBytes, diagnostics.scratchBytes, diagnostics.highScratchBytes], [256, 0, 0]);
  copySharedPagePixels(image, diagnostics, 4);
  assert.deepEqual(
    [
      diagnostics.canonicalBytes,
      diagnostics.scratchBytes,
      diagnostics.highScratchBytes,
      diagnostics.highTemporaryBytes
    ],
    [256 + 340, 0, 256, 256 + 340 + 256]
  );
});

test('PC07 a page converted some rows at a time is the page converted whole', () => {
  const width = 7,
    height = 9,
    pixels = Uint8Array.from({ length: 4 * width * height }, (_, i) => (i * 37) & 255),
    image = createImageData2D({ width, height, pixels }),
    whole = copySharedPagePixels(image),
    parts = [
      [0, 1],
      [1, 5],
      [6, 3]
    ].flatMap(([y, rows]) => [...copySharedPageRows(image, y, rows)]);
  assert.deepEqual(parts, [...whole]);
  assert.throws(() => copySharedPageRows(image, 8, 2), RangeError);
});
