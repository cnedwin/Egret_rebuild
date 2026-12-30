// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import { resolveBodyShape } from '../../examples/open-world/atelier/body.mjs';

const make = options => createFigure(W, { cloth: {} }, { triangles: 5400, ...options });
const data = (figure, part, name = 'position') => figure.meshes[part].geometry.getAttribute(name).data;
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.000002, a + ' vs ' + b);
const height = (figure, bone) => figure.bones[bone].matrixWorld[13];
const sizes = [
  { height: 1.48, shoulders: 0.82, chest: 0.8, waist: 0.76, hips: 0.82, legs: 1.1, build: 0.8 },
  { height: 2.08, shoulders: 1.22, chest: 1.28, waist: 1.3, hips: 1.22, legs: 0.9, build: 1.25 }
];

test('Body recipes validate before creating meshes and do not mutate the source', () => {
  const source = { height: 1.72, legs: 1.07 };
  const shape = resolveBodyShape(source);
  assert.deepEqual(shape, { ...source, shoulders: 1, chest: 1, waist: 1, hips: 1, build: 1 });
  assert.ok(Object.isFrozen(shape));
  source.height = 1.83;
  assert.equal(shape.height, 1.72);
  for (const field of Object.keys(shape)) {
    for (const value of [NaN, Infinity, -Infinity, '1', null, undefined, 0, 6]) {
      assert.throws(() => make({ shape: { [field]: value } }), RangeError);
    }
  }
  for (const invalid of [47, [], null, { chestSize: 1 }, JSON.parse('{"__proto__":1}')]) {
    assert.throws(() => make({ shape: invalid }), TypeError);
  }
  assert.throws(() => make({ headless: 1 }), TypeError);
});

test('Unmodified figures share geometry; bespoke recipes keep independently releasable copies', () => {
  const a = make({}),
    b = make({}),
    other = make({ shape: {} }),
    twin = make({ shape: {} });
  assert.equal(a.ownsGeometry, false);
  assert.equal(other.ownsGeometry, true);
  assert.equal(a.shape.height, 1.825);
  for (const [part, mesh] of Object.entries(a.meshes)) {
    assert.equal(mesh.geometry, b.meshes[part].geometry);
    assert.notEqual(mesh.geometry, other.meshes[part].geometry);
    assert.notEqual(other.meshes[part].geometry, twin.meshes[part].geometry);
    for (const key of ['position', 'normal', 'weights', 'joints', 'tangent', 'uv']) {
      assert.deepEqual(data(a, part, key), data(other, part, key));
    }
    other.meshes[part].geometry.dispose();
    assert.ok(data(twin, part).length > 0);
  }
});

test('Only bare head and neck sheets disappear, leaving the hands and all sockets', () => {
  const figure = make({ headless: true, shape: sizes[1], skin: 0xe7bf95 });
  assert.equal(figure.ownsGeometry, true);
  assert.equal(figure.meshes.hair, undefined);
  assert.ok(figure.bones.head && figure.bones.jaw && figure.bones.finger42R);
  assert.equal(figure.skeleton.bones.length, 160);
  const skin = data(figure, 'skin');
  let left = false,
    right = false;
  for (let i = 0; i < skin.length; i += 3) {
    left ||= skin[i] > 0.2;
    right ||= skin[i] < -0.2;
    assert.ok(skin[i + 1] < figure.measurements.shoulderY - 0.25);
  }
  assert.ok(left && right);
});

test('Height and leg fraction preserve head dimensions, grip lengths, ground and normalized skinning', () => {
  const base = make({});
  for (const shape of sizes) {
    const figure = make({ shape }),
      m = figure.measurements;
    figure.object.updateWorldMatrices();
    close(m.height, shape.height);
    close(m.headY, shape.height - 0.225);
    close(height(figure, 'hips'), m.hipY);
    close(height(figure, 'upperArmL'), m.shoulderY);
    close(figure.bones.upperArmL.matrixWorld[12] - figure.bones.upperArmR.matrixWorld[12], m.shoulderWidth);
    close(height(figure, 'footR'), 0.09);
    close(height(figure, 'thighL') - height(figure, 'footL'), 0.84 * m.strideScale);
    for (const part of ['finger11L', 'finger12R', 'toeR', 'jaw', 'eyeL']) {
      for (let i = 0; i < 3; i++) close(figure.bones[part].position[i], base.bones[part].position[i]);
    }
    for (const part of ['hair', 'boots']) {
      const a = data(base, part),
        b = data(figure, part);
      assert.equal(a.length, b.length);
      for (let i = 0; i < b.length; i += 3) {
        if (part === 'hair') {
          close(a[i], b[i]);
          close(a[i + 1] + shape.height - 1.825, b[i + 1]);
          close(a[i + 2], b[i + 2]);
        } else if (a[i + 1] <= 0.09) close(a[i + 1], b[i + 1]);
      }
    }
    figure.speed = 0.65;
    figure.update(0.46);
    figure.object.updateWorldMatrices();
    figure.skeleton.update(2);
    assert.ok(figure.skeleton.boneMatrices.every(Number.isFinite));
    assert.ok(Math.abs(figure.bones.hips.position[1] - m.hipY) < 0.04);
    for (const part of Object.keys(figure.meshes)) {
      assert.ok(data(figure, part).every(Number.isFinite));
      const w = data(figure, part, 'weights'),
        j = data(figure, part, 'joints');
      for (let i = 0; i < w.length; i += 4) close(w[i] + w[i + 1] + w[i + 2] + w[i + 3], 1);
      assert.ok(j.every(v => v < figure.skeleton.bones.length));
    }
  }
});

test('Width parameters change their garment region while the same skull stays in place', () => {
  const a = make({});
  for (const [field, target] of [
    ['shoulders', 'coat'],
    ['chest', 'coat'],
    ['waist', 'coat'],
    ['hips', 'trousers'],
    ['build', 'coat']
  ]) {
    const b = make({ shape: { [field]: 1.17 } });
    assert.ok(data(a, target).some((x, i) => Math.abs(x - data(b, target)[i]) > 0.004));
    assert.deepEqual(data(a, 'hair'), data(b, 'hair'));
  }
});

test('Fitted shoulders lift the whole arm without moving head, feet or hip sockets', () => {
  for (const shape of [{}, ...sizes]) {
    const base = make({ shape }),
      actor = make({ shape, headless: true });
    for (const rig of [base, actor]) {
      for (const joint of Object.values(rig.bones)) joint.setRotation(0, 0, 0);
      rig.object.updateWorldMatrices();
    }
    for (const name of ['head', 'eyeR', 'hips', 'shinL', 'footR']) close(height(actor, name), height(base, name));
    for (const name of ['upperArmL', 'foreArmR', 'handL', 'finger32R']) {
      close(height(actor, name), height(base, name) + 0.03);
    }
    close(actor.measurements.shoulderY, height(actor, 'upperArmR'));
    W.disposeSubtree3D(actor.object);
    W.disposeSubtree3D(base.object);
  }
});

test('Fitted elbows and knees bend without stretching a cloth edge to twice its rest length', () => {
  const actor = make({ triangles: 24000, headless: true });
  for (const joint of Object.values(actor.bones)) joint.setRotation(0, 0, 0);
  for (const side of ['L', 'R']) {
    actor.bones['upperArm' + side].setRotation(-0.84, 0, 0);
    actor.bones['foreArm' + side].setRotation(-1.53, 0, 0);
    actor.bones['thigh' + side].setRotation(-0.71, 0, 0);
    actor.bones['shin' + side].setRotation(1.39, 0, 0);
  }
  actor.object.updateWorldMatrices();
  actor.skeleton.update(1);
  // Sample the same weighted bone transforms as the shader. These meshes
  // have identity bind matrices and the test figure stands at the origin.
  const matrices = actor.skeleton.boneMatrices;
  for (const part of ['coat', 'trousers']) {
    const p = data(actor, part),
      idx = actor.meshes[part].geometry.index.data;
    const joints = data(actor, part, 'joints'),
      weights = data(actor, part, 'weights'),
      uv = data(actor, part, 'uv');
    const q = new Float64Array(p.length);
    let start = -1;
    for (let i = 0, panel = 0; i < p.length / 3; i++) {
      if (i && uv[i * 2 + 1] < uv[i * 2 - 1]) panel++;
      // Ignore the trunk, hem and pelvis. Each material ends with its two limbs.
      if (panel < (part === 'coat' ? 2 : 1)) continue;
      if (start === -1) start = i;
      for (let j = 4 * i; j < 4 * i + 4; j++) {
        if (!weights[j]) continue;
        for (let c = 0; c < 3; c++) {
          const k = 16 * joints[j] + c;
          q[3 * i + c] +=
            weights[j] *
            (p[3 * i] * matrices[k] +
              p[3 * i + 1] * matrices[k + 4] +
              p[3 * i + 2] * matrices[k + 8] +
              matrices[k + 12]);
        }
      }
    }
    const length = (a, i, j) => Math.hypot(a[i] - a[j], a[i + 1] - a[j + 1], a[i + 2] - a[j + 2]);
    let largest = 0;
    assert.ok(start >= 0);
    for (let k = 0; k < idx.length; k++) {
      if (idx[k] < start) continue;
      const i = 3 * idx[k],
        j = 3 * idx[k % 3 === 2 ? k - 2 : k + 1];
      largest = Math.max(largest, length(q, i, j) / length(p, i, j));
    }
    assert.ok(largest > 1.05 && largest < 2, part + ' stretch ' + largest);
  }
  W.disposeSubtree3D(actor.object);
});
