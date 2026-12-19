// SPDX-License-Identifier: Apache-2.0
// CPU UNIT under the permission for built engine/dist/rendering helpers: the page bytes a Host uploads for a picture
// (copySharedPagePixels of the engine) are the bytes that the public premultiplyImageData2D gives a build tool that
// compresses a page. Both keep their own copy of the rule; this file holds them equal for every alpha and channel
// byte, through both loops of the engine. It establishes equal CPU output, not GPU execution.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageData2D, premultiplyImageData2D } from '@egret/engine';
import { copySharedPagePixels } from '../../packages/engine/dist/rendering/sharedColor2D.js';

const image = (width, height, write) => {
  const pixels = new Uint8Array(new ArrayBuffer(width * height * 4));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) write(pixels, (y * width + x) * 4, x, y);
  return createImageData2D({ width, height, pixels });
};

test('SPP01 every alpha with every channel byte gives the same page bytes', () => {
  // Column = channel byte, row = alpha: all 65,536 pairs, each channel of a pixel a different byte.
  const all = image(256, 256, (pixels, offset, code, alpha) =>
    pixels.set([code, 255 - code, (code * 7 + alpha) & 255, alpha], offset)
  );
  const engine = copySharedPagePixels(all);
  const contracts = premultiplyImageData2D(all);
  assert.equal(contracts.byteLength, all.byteLength);
  assert.deepEqual(contracts, engine);
});

test('SPP02 runs of transparent and opaque pixels, which the engine copies by word, give the same bytes', () => {
  // Blocks of 1,024 pixels whose sampled pairs are 0 or 255 take the engine's endpoint loop; others do not.
  const runs = image(1024, 8, (pixels, offset, x, y) => {
    const alpha = y % 2 === 0 ? (x % 64 < 32 ? 0 : 255) : x % 3 === 0 ? 128 : 255;
    pixels.set([x & 255, (x * 3) & 255, y * 31, alpha], offset);
  });
  assert.deepEqual(premultiplyImageData2D(runs), copySharedPagePixels(runs));
});

test('SPP03 premultiplyImageData2D writes into a given array and leaves the bytes after the picture alone', () => {
  const small = image(3, 2, (pixels, offset, x, y) => pixels.set([200, 100, 50, x * 100 + y], offset));
  const output = new Uint8Array(new ArrayBuffer(small.byteLength + 4)).fill(9);
  assert.equal(premultiplyImageData2D(small, output), output);
  assert.deepEqual(output.subarray(0, small.byteLength), copySharedPagePixels(small));
  assert.deepEqual([...output.subarray(small.byteLength)], [9, 9, 9, 9]);
  assert.throws(() => premultiplyImageData2D(small, new Uint8Array(new ArrayBuffer(small.byteLength - 1))), RangeError);
});
