// SPDX-License-Identifier: Apache-2.0
// The trees and the building that the open world examples make in code: their levels must be the same thing, coarser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createGatehouse } from '../../examples/open-world/kit/building.mjs';
import { TREE_KINDS, createTree } from '../../examples/open-world/kit/trees.mjs';

function seeded(state) {
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
const triangles = level => level.geometry.index.count / 3;

function sound(level, name) {
  const { geometry } = level,
    position = geometry.getAttribute('position').data,
    normal = geometry.getAttribute('normal').data;
  assert.ok(position.every(Number.isFinite), `${name}: a place that is no number`);
  assert.ok(geometry.index.data.every(index => index < geometry.vertexCount));
  for (let i = 0; i < normal.length; i += 3) {
    const length = Math.hypot(normal[i], normal[i + 1], normal[i + 2]);
    assert.ok(Math.abs(length - 1) < 0.01, `${name}: normal ${i / 3} is ${length} long`);
  }
}

test('MA01 a tree keeps its size over three levels, each far lighter than the one before', () => {
  for (const kind of Object.keys(TREE_KINDS))
    for (const seed of [1, 2, 3]) {
      const { levels, height } = createTree(W, { kind, seed, seeded });
      assert.equal(levels.length, 3);
      const [near, middle, far] = levels.map(triangles);
      assert.ok(near > middle * 1.8 && middle > far * 1.8 && far > 80, `${kind}: ${near}, ${middle}, ${far}`);
      const [, , , radius] = levels[0].geometry.boundingSphere;
      for (const level of levels) {
        sound(level, kind);
        assert.ok(Math.abs(level.geometry.boundingSphere[3] / radius - 1) < 0.35, `${kind} changes its size`);
        assert.ok(level.geometry.boundingBox[4] > height * 0.7);
        const [bark, leaves] = level.material;
        assert.equal(level.geometry.groups.length, 2);
        assert.deepEqual([bark.alphaMode, leaves.alphaMode, leaves.side], ['opaque', 'mask', 'front']);
      }
    }
});

test('MA02 one seed always grows one tree, and another seed another', () => {
  const grown = seed =>
    createTree(W, { kind: 'oak', seed, seeded }).levels[1].geometry.getAttribute('position').data.slice();
  assert.deepEqual(grown(4), grown(4));
  assert.notDeepEqual(grown(4), grown(5));
  assert.throws(() => createTree(W, { kind: 'palm', seeded }), /oak, birch, spruce/);
});

test('MA03 texels of a leaf without paint take the colour of the paint, not black', () => {
  const { data } = createTree(W, { seeded }).levels[0].material[1].map.source;
  let painted = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 0) painted++;
    else assert.ok(data[i + 1] > 40, `texel ${i / 4} is dark`);
  }
  assert.ok(painted > data.length / 4 / 8);
});

test('MA05 the solid that casts for a tree is far lighter than its coarsest model and stays within its crown', () => {
  for (const kind of Object.keys(TREE_KINDS)) {
    const { levels, shadow } = createTree(W, { kind, seed: 4, seeded });
    sound(shadow, kind);
    assert.ok(triangles(shadow) * 3 < triangles(levels[2]), `${kind}: ${triangles(shadow)}`);
    assert.equal(shadow.material.alphaMode, 'opaque');
    const [x0, y0, z0, x1, y1, z1] = levels[0].geometry.boundingBox,
      own = shadow.geometry.boundingBox;
    assert.ok(own[0] > x0 - 0.3 && own[2] > z0 - 0.3 && own[3] < x1 + 0.3 && own[5] < z1 + 0.3, kind);
    assert.ok(own[1] < y0 + 0.5 && own[4] > y1 * 0.75 && own[4] < y1 + 0.3, `${kind}: ${own}, ${y0} to ${y1}`);
  }
});

test('MA04 the gatehouse keeps its walls and roof over three levels', () => {
  const { levels } = createGatehouse(W, { seeded }),
    [near, middle, far] = levels.map(triangles);
  assert.ok(near > 8000 && middle < near / 5 && far < middle / 2, `${near}, ${middle}, ${far}`);
  const [first, ...others] = levels.map(level => level.geometry.boundingBox);
  for (const box of others)
    for (let axis = 0; axis < 6; axis++) assert.ok(Math.abs(box[axis] - first[axis]) < 0.12, `side ${axis} moves`);
  levels.forEach(level => sound(level, 'gatehouse'));
});
