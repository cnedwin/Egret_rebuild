// SPDX-License-Identifier: Apache-2.0
// MotionForge cut selections add up: a trace never clears what another selection claimed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cutParts } from '../../tools/motionforge/lib/cut.mjs';

// A 30 x 10 opaque source: red x < 10, blue 10 <= x < 20, green x >= 20 (left to the first part).
const W = 30,
  H = 10;
const data = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++)
    data.set(x < 10 ? [220, 20, 20, 255] : x < 20 ? [20, 20, 220, 255] : [20, 220, 20, 255], (y * W + x) * 4);
const source = { width: W, height: H, data };
const red = { r: [200, 255], b: [0, 40] };
const blue = { r: [0, 40], b: [200, 255] };

function ownedColumns(partB) {
  const plan = {
    size: [W, H],
    drawOrder: ['a', 'b'],
    parts: [
      { name: 'a', parent: null, pivot: [25, 5] },
      { name: 'b', parent: 'a', pivot: [10, 5], ...partB }
    ]
  };
  const { manifest, images } = cutParts(source, plan, { readImage: () => null, readMask: () => null });
  const part = manifest.parts.find(p => p.name === 'b');
  const image = images.get('b.png');
  const columns = new Set();
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) if (image.data[(y * image.width + x) * 4 + 3]) columns.add(part.left + x);
  return [...columns].sort((p, q) => p - q);
}
const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

test('a later trace adds to what an earlier trace claimed', () => {
  const columns = ownedColumns({
    traces: [
      { area: [0, 0, 12, 10], seed: [2, 2], color: red, close: 1 },
      { area: [8, 0, 20, 10], seed: [15, 2], color: blue, close: 1 }
    ]
  });
  assert.deepEqual(columns, range(0, 20));
});

test('a trace adds to a rectangle instead of clearing it', () => {
  const columns = ownedColumns({
    rectangles: [[0, 0, 10, 10]],
    traces: [{ area: [5, 0, 20, 10], seed: [15, 2], color: blue, close: 1 }]
  });
  assert.deepEqual(columns, range(0, 20));
});

test('an exclusion stays out after a trace', () => {
  const columns = ownedColumns({
    excludeRectangles: [[10, 0, 12, 10]],
    traces: [{ area: [10, 0, 20, 10], seed: [15, 2], color: blue, close: 1 }]
  });
  assert.deepEqual(columns, range(12, 20));
});

test('one trace alone still claims exactly its colour', () => {
  const columns = ownedColumns({ traces: [{ area: [0, 0, 30, 10], seed: [15, 2], color: blue, close: 1 }] });
  assert.deepEqual(columns, range(10, 20));
});
