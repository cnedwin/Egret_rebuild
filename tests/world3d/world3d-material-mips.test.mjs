// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { colorChain, maskCoverage } from '../../tools/lib/textures3d.mjs';
import { readArguments } from '../../tools/encode-textures3d.mjs';

test('cutout correction matches achievable coverage without changing the base or feeding the next level', () => {
  const data = new Uint8Array(16 * 16 * 4).fill(255);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      data[(y * 16 + x) * 4 + 3] = ((x >> 1) + 2 * (y >> 1)) % 4 === 0 ? 255 : x & 1 && y & 1 ? 0 : 150;
    }
  const ref = colorChain(data, 16, 16, true);
  const levels = colorChain(data, 16, 16, true, { alphaCutoff: 0.5 });
  assert.deepEqual(levels[0].data, data);
  let improved = false;
  const target = maskCoverage(data, 0.5);
  levels.forEach(({ data: pixels }, level) => {
    const before = ref[level].data;
    const error = p => Math.abs(maskCoverage(p, 0.5) - target);
    assert.ok(error(pixels) <= error(before));
    improved ||= error(pixels) < error(before);
    for (let i = 0; i < pixels.length; i++)
      if (i % 4 !== 3 || before[i] === 0 || before[i] === 255) assert.equal(pixels[i], before[i]);
  });
  assert.ok(improved);
  assert.deepEqual(ref, colorChain(data, 16, 16, true, {}));
});

test('ORM preserves AO and metallic, filtering roughness as squared width including odd sizes', () => {
  const data = new Uint8Array(8 * 12 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([i % 251, i % 8 ? 255 : 0, 52, 255], i);
  const ordinary = colorChain(data, 8, 12, false);
  const orm = colorChain(data, 8, 12, false, { orm: true });
  assert.deepEqual(orm[0], ordinary[0]);
  for (let level = 1; level < orm.length; level++) {
    const { data: pixels } = orm[level];
    for (let i = 0; i < pixels.length; i++) assert.equal(pixels[i], i % 4 === 1 ? 180 : ordinary[level].data[i]);
  }
  assert.throws(() => colorChain(data, 8, 12, true, { orm: true }), /linear/);
  const opts = (...args) => readArguments(['map.png', '--format', 'bc7', ...args]).options;
  assert.ok(opts('--orm').linear);
  assert.equal(opts('--alpha-cutoff', '0.4').alphaCutoff, 0.4);
  for (const bad of ['0', '1.1', 'NaN']) assert.throws(() => opts('--alpha-cutoff', bad), /alpha-cutoff/);
  assert.throws(() => opts('--alpha-cutoff', '0.5', '--orm'), /alpha-cutoff/);
  assert.throws(() => opts('--format', 'bc5', '--orm'), /bc7/);
});
