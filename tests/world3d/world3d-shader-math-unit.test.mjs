// SPDX-License-Identifier: Apache-2.0
// UNIT: the private shader-math builder of World3D, imported from the built rendering helpers as private geometry unit
// tests may be. Its JavaScript evaluation of the instance normal matrix must agree with the public CPU function
// mat3NormalFromMat4, and both of its definitions must stay inside the language: one function, let bindings and one
// return, no control flow, no texture or uniform access. Whether the shaders use it is checked through the public
// entries in world3d-instance-normals.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mat3NormalFromMat4, mat4Compose } from '@egret/engine/world3d';
import {
  INSTANCE_NORMAL_3D,
  column,
  cross,
  div,
  dot,
  mat3,
  mul,
  num,
  selectZero,
  shaderFunction3D,
  xyz
} from '../../packages/engine/dist/rendering/world3d/shaderMath3D.js';

const compose = (t, q, s) => mat4Compose(new Float32Array(16), t, q, s);
const turn = (x, y, z, angle) => {
  const l = Math.hypot(x, y, z),
    s = Math.sin(angle / 2) / l;
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};
const MATRICES = {
  'identity': compose([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]),
  'uniform scale': compose([1, 2, 3], [0, 0, 0, 1], [2, 2, 2]),
  'non-uniform scale': compose([0, 0, 0], [0, 0, 0, 1], [1, 2, 3]),
  'turned non-uniform scale': compose([4, -1, 2], turn(1, 2, 3, 0.7), [3, 0.5, 1.25]),
  'shear': Float32Array.from([1, 0, 0, 0, 0.75, 1, 0, 0, 0.2, -0.4, 1, 0, 0, 0, 0, 1]),
  'mirror (negative determinant)': compose([0, 1, 0], turn(0, 1, 0, 1.1), [-1, 2, 1]),
  'collapsed (zero determinant)': compose([0, 0, 0], [0, 0, 0, 1], [1, 0, 2]),
  'tiny scale': compose([0, 0, 0], turn(1, 0, 1, 0.3), [1e-3, 2e-3, 5e-4])
};

test('SM01 the instance normal matrix agrees with mat3NormalFromMat4', () => {
  for (const [name, matrix] of Object.entries(MATRICES)) {
    const expected = mat3NormalFromMat4(new Float32Array(9), matrix);
    const actual = INSTANCE_NORMAL_3D.evaluate([...matrix]);
    assert.equal(actual.length, 9, name);
    const largest = Math.max(...expected.map(Math.abs), 1e-30);
    actual.forEach((value, i) =>
      assert.ok(Math.abs(value - expected[i]) <= largest * 1e-6, `${name} [${i}]: ${value} against ${expected[i]}`)
    );
  }
  // A flat matrix gives the normal of the plane it leaves, and one that leaves a line or a point gives none.
  const flat = INSTANCE_NORMAL_3D.evaluate([...compose([0, 0, 0], [0, 0, 0, 1], [2, 3, 0])]);
  assert.deepEqual(flat.map(Math.abs), [0, 0, 0, 0, 0, 0, 0, 0, 6]);
  for (const scale of [
    [2, 0, 0],
    [0, 0, 0]
  ])
    assert.deepEqual(
      INSTANCE_NORMAL_3D.evaluate([...compose([0, 0, 0], turn(1, 2, 3, 0.7), scale)]).map(Math.abs),
      new Array(9).fill(0)
    );
});

test('SM02 both definitions are one function of let bindings and one return', () => {
  const { glsl, wgsl, name } = INSTANCE_NORMAL_3D;
  assert.equal(name, 'egretInstanceNormal');
  assert.match(glsl, /^mat3 egretInstanceNormal\(mat4 m\) \{\n/);
  assert.match(wgsl, /^fn egretInstanceNormal\(m: mat4x4f\) -> mat3x3f \{\n/);
  for (const text of [glsl, wgsl]) {
    assert.equal(text.match(/\breturn\b/g).length, 1);
    assert.equal(text.match(/[{}]/g).join(''), '{}');
    assert.doesNotMatch(text, /\b(if|else|for|while|loop|switch|discard|texture\w*|textureSample\w*|uniform|var)\b/);
  }
  assert.match(wgsl, /select\(\(1\.0 \/ det\), 1\.0, det == 0\.0\)/);
  assert.match(glsl, /\(det == 0\.0 \? 1\.0 : \(1\.0 \/ det\)\)/);
});

test('SM03 the language refuses what it does not have', () => {
  assert.throws(() => shaderFunction3D('instanceNormal', [['m', 'mat4']], ({ m }) => m), /function name/);
  assert.throws(() => shaderFunction3D('egretX', [['m', 'mat4']], ({ m }, bind) => (bind('m', m), m)), /name m/);
  assert.throws(() => shaderFunction3D('egretX', [['m', 'mat4']], ({ m }) => mul(m, m)), /mat4 \* mat4/);
  assert.throws(() => shaderFunction3D('egretX', [['v', 'vec3']], ({ v }) => xyz(v)), /xyz of vec3/);
  assert.throws(() => shaderFunction3D('egretX', [['m', 'mat3']], ({ m }) => column(m, 3)), /column 3/);
  assert.throws(() => shaderFunction3D('egretX', [['v', 'vec3']], ({ v }) => dot(v, num(1))), /dot/);
  assert.throws(() => shaderFunction3D('egretX', [['v', 'vec3']], ({ v }) => cross(v, num(1))), /cross/);
  assert.throws(() => shaderFunction3D('egretX', [['m', 'mat3']], ({ m }) => div(num(1), m)), /float \/ mat3/);
  assert.throws(() => shaderFunction3D('egretX', [['m', 'mat3']], ({ m }) => selectZero(num(0), m, m)), /selectZero/);
  assert.throws(() => shaderFunction3D('egretX', [['v', 'vec3']], ({ v }) => mat3(v, v, num(1))), /mat3/);
  assert.throws(() => num(Number.NaN), /finite/);
  const negate = shaderFunction3D('egretNegate', [['x', 'float']], ({ x }) => mul(x, num(-2)));
  assert.equal(negate.evaluate(3), -6);
  assert.match(negate.glsl, /\(x \* \(-2\.0\)\)/);
  assert.throws(() => negate.evaluate([1, 2, 3]), /not a float/);
});
