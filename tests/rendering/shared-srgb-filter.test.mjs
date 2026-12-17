// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedMaterial2D, DisplayObjectContainer } from '@egret/engine';
test('premultiplied sRGB interpolation is opt-in, persists across blend changes and rejects linear-light mipmaps', () => {
  const node = new DisplayObjectContainer();
  try {
    assert.equal(createSharedMaterial2D({}).filter, 'nearest');
    node.sharedMaterial = createSharedMaterial2D({ filter: 'linear-srgb', addressU: 'repeat' });
    node.blendMode = 'add';
    const m = node.sharedMaterial;
    assert.deepEqual([m.filter, m.minFilter, m.magFilter], Array(3).fill('linear-srgb'));
    assert.equal(m.addressU, 'repeat');
    assert.equal(m.blend, 'add-accumulate');
    assert.throws(() => createSharedMaterial2D({ filter: 'linear-srgb', mipmapFilter: 'linear' }), TypeError);
    assert.throws(() => createSharedMaterial2D({ filter: 'linear-srgb', minFilter: 'linear' }), TypeError);
  } finally {
    node.dispose();
  }
});
