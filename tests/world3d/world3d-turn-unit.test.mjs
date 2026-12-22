// SPDX-License-Identifier: Apache-2.0
// UNIT: which way a matrix turns triangles, imported from the built rendering helpers as private geometry unit tests may
// be. Places turned and pressed flat inside each other are flat, whatever rounding leaves of their determinant, and a
// part that is only thin or long still mirrors. What the draws show is checked through the public entries in
// world3d-draw-sides.test.mjs, and the shaders by tools/world3d.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mat4Compose, mat4Multiply } from '@egret/engine/world3d';
import {
  FLAT_TURN_3D,
  TURN_GLSL_3D,
  TURN_WGSL_3D,
  turnOf3D
} from '../../packages/engine/dist/rendering/world3d/turn3D.js';

let seed = 7;
const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296) * 2 - 1;
/** A place of random turns and scales, `press` of them flat along one axis, and whether it mirrors. */
function place(depth, press) {
  let matrix = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    sign = 1;
  for (let i = 0; i < depth; i++) {
    const turn = [random(), random(), random(), random()],
      length = Math.hypot(...turn),
      scale = [0, 0, 0].map(() => (random() < 0 ? -1 : 1) * 2 ** random());
    for (const value of scale) sign *= Math.sign(value);
    if (i === depth >> 1) scale[i % 3] *= press;
    const local = mat4Compose(
      new Float32Array(16),
      [random(), random(), random()],
      turn.map(value => value / length),
      scale
    );
    matrix = mat4Multiply(new Float32Array(16), matrix, local);
  }
  return { matrix, sign };
}

test('TU01 a flat place is flat after turns, and a thin one still turns the way it did', () => {
  for (let i = 0; i < 4000; i++) {
    const depth = 1 + (i % 6);
    assert.equal(turnOf3D(place(depth, 0).matrix), 0);
    for (const press of [1, 0.02]) {
      const { matrix, sign } = place(depth, press);
      assert.equal(turnOf3D(matrix), sign);
    }
  }
});

test('TU02 a long thin part mirrors, and one without a side has no turn', () => {
  const scaled = (...scale) => mat4Compose(new Float32Array(32), [0, 0, 0], [0, 0, 0, 1], scale);
  assert.equal(turnOf3D(scaled(-20, 0.02, 0.02)), -1);
  assert.equal(turnOf3D(scaled(1, 1, -1e-3)), -1);
  assert.equal(turnOf3D(scaled(1e-6, 1e-6, 1e-6)), 1);
  assert.equal(turnOf3D(scaled(-1, 1, 0)), 0);
  for (const scale of [
    [1, 0, 0],
    [0, 0, 0]
  ])
    assert.ok(Number.isNaN(turnOf3D(scaled(...scale))));
  const two = new Float32Array(32);
  two.set(scaled(-1, 1, 1).subarray(0, 16), 16);
  assert.equal(turnOf3D(two, 16), -1);
});

test('TU03 both shaders ask with the square of the same number', () => {
  const square = (FLAT_TURN_3D ** 2).toFixed(10);
  assert.ok(Math.abs(Number(square) / FLAT_TURN_3D ** 2 - 1) < 1e-9);
  for (const source of [TURN_GLSL_3D, TURN_WGSL_3D]) assert.equal(source.split(' > ' + square).length, 2);
});

test('TU04 the WGSL calls no built-in function, which a hook may hide behind one of its own', () => {
  const called = [...TURN_WGSL_3D.matchAll(/(?<!fn )\b([a-z]\w*)\(/gi)].map(found => found[1]);
  assert.deepEqual([...new Set(called)].sort(), ['egretLongest', 'mat3x3f']);
});
