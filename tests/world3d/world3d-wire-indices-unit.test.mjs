// SPDX-License-Identifier: Apache-2.0
// UNIT: the private wireframe edge-list module of World3D, imported from the built rendering helpers as private
// geometry unit tests may be. The revision it remembers for a geometry must not hold the geometry's index attribute:
// after setIndex the replaced attribute can be collected before any wireframe draws again, and the revision still
// changes exactly when the edge list may have. Which buffers each renderer writes again after an edit is checked
// through the public entries in world3d-upload-keys.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createBoxGeometry3D } from '@egret/engine/world3d';
import { wireRevision3D } from '../../packages/engine/dist/rendering/world3d/wireIndices3D.js';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');

/** Whether the target of `ref` is collected within a few full collections, each after the current job ends. */
async function collected(ref) {
  for (let i = 0; i < 10 && ref.deref() !== undefined; i++) {
    await new Promise(resolve => setImmediate(resolve));
    gc();
  }
  return ref.deref() === undefined;
}

test('WI01 a replaced index attribute is not kept alive by the revision of the edge list', async () => {
  const geometry = createBoxGeometry3D({});
  const first = wireRevision3D(geometry);
  const replaced = new WeakRef(geometry.index);
  geometry.setIndex(Array.from(geometry.index.data).reverse());
  assert.equal(await collected(replaced), true);
  const second = wireRevision3D(geometry);
  assert.notEqual(second, first);
  assert.equal(wireRevision3D(geometry), second);
});

test('WI02 the revision changes when the index is replaced, removed or touched, and stays otherwise', () => {
  const geometry = createBoxGeometry3D({});
  const seen = [wireRevision3D(geometry)];
  const step = edit => {
    edit();
    const revision = wireRevision3D(geometry);
    assert.equal(seen.includes(revision), false);
    assert.equal(wireRevision3D(geometry), revision);
    seen.push(revision);
  };
  step(() => geometry.index.touch());
  step(() => geometry.setIndex(Array.from(geometry.index.data).reverse()));
  step(() => geometry.setIndex(undefined));
  step(() => geometry.touch());
  // A second geometry starts with a revision of its own.
  assert.equal(seen.includes(wireRevision3D(createBoxGeometry3D({}))), false);
});
