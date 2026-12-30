// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import { addTrim } from '../../examples/open-world/atelier/trim.mjs';

import { fitBodyShape } from '../../examples/open-world/atelier/body.mjs';
import { makeIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { compile } from '../../examples/open-world/atelier/batch.mjs';
import { design } from '../../examples/open-world/atelier/sculpt.mjs';
import { robes } from '../../examples/open-world/atelier/robes.mjs';

const make = shape => createFigure(W, { cloth: {} }, { headless: true, shape, triangles: 24000 });
const byName = (bone, name) => bone.children.find(mesh => mesh.name === name);
const parts = figure => {
  const b = figure.bones;
  return [
    byName(b.hips, 'sash'),
    ...['L', 'R'].flatMap(s => [
      byName(b['foreArm' + s], 'bracer' + s),
      byName(b['shin' + s], 'gaiter' + s),
      byName(b['foot' + s], 'toecap' + s)
    ]),
    ...['L', 'R'].map(s => byName(b['upperArm' + s], 'mantle' + s))
  ];
};

test('Costume details follow each socket, toggle together and release with their owner', () => {
  const a = make({}),
    b = make({ height: 1.61, legs: 1.04 });
  assert.throws(() => addTrim(W, a, -1), RangeError);
  const show = addTrim(W, a, 0);
  addTrim(W, b, 1);
  const nodes = parts(a);
  assert.equal(nodes.length, 9);
  assert.equal(new Set(nodes.map(p => p.material)).size, 1);
  const skull = a.bones.head.getWorldPosition().slice();
  for (const mesh of nodes) {
    assert.ok(mesh.visible);
    const rgb = mesh.geometry.getAttribute('color').data;
    assert.ok(rgb.every(n => n >= 0 && n <= 1));
    assert.ok(mesh.geometry.getAttribute('normal').data.every(Number.isFinite));
  }
  assert.equal(a.meshes.boots.visible, false);
  show(false);
  assert.equal(a.meshes.boots.visible, true);
  assert.ok(nodes.every(p => !p.visible));
  assert.ok(parts(b).every(p => p.visible));
  show(true);
  assert.equal(a.meshes.boots.visible, false);
  assert.ok(nodes.every(p => p.visible));
  assert.deepEqual(a.bones.head.getWorldPosition(), skull);
  a.speed = 1;
  a.update(0.4);
  a.object.updateWorldMatrices();
  assert.ok(nodes.every(p => p.matrixWorld.every(Number.isFinite)));
  const disposed = W.disposeSubtree3D(a.object);
  assert.ok(nodes.every(p => disposed.geometries.includes(p.geometry) && disposed.materials.includes(p.material)));
  assert.ok(parts(b).every(p => !p.geometry.isDisposed && !p.material.isDisposed));
  W.disposeSubtree3D(b.object);
});

// Compare support in 16 directions at the middle of an actual rest-pose ring.
// A vertex of the original garment outside that hull would poke through.
function outline(mesh, y, offset, keep) {
  const p = mesh.geometry.getAttribute('position').data,
    idx = mesh.geometry.index.data;
  const reach = new Array(16).fill(-Infinity);
  // Sleeve and torso share one coat mesh. Resetting v begins a separate panel.
  const uv = mesh.geometry.getAttribute('uv')?.data;
  const panels = [];
  if (mesh.name === 'coat')
    for (let i = 0, panel = 0; i < uv.length; i += 2) {
      if (i > 0 && uv[i + 1] < uv[i - 1]) panel++;
      panels.push(panel);
    }
  for (let i = 0; i < idx.length; i++) {
    const a = idx[i] * 3,
      b = idx[i % 3 === 2 ? i - 2 : i + 1] * 3;
    const u = (y - offset[1] - p[a + 1]) / (p[b + 1] - p[a + 1]);
    if (!(u >= 0 && u <= 1)) continue;
    const x = offset[0] + p[a] + (p[b] - p[a]) * u;
    if (!keep(x, panels[a / 3])) continue;
    const z = offset[2] + p[a + 2] + (p[b + 2] - p[a + 2]) * u;
    for (let k = 0; k < reach.length; k++) {
      const angle = (2 * Math.PI * k) / reach.length;
      reach[k] = Math.max(reach[k], x * Math.cos(angle) + z * Math.sin(angle));
    }
  }
  assert.ok(reach.every(Number.isFinite), mesh.name + ' at ' + y);
  return reach;
}

test('Waist, forearm and shin bands cover the visible cloth in the bind pose', () => {
  for (const shape of [
    {},
    { height: 1.62, legs: 1.08, waist: 0.86, hips: 0.93, build: 0.87 },
    { height: 1.95, legs: 0.92, waist: 1.23, hips: 1.16, build: 1.22 },
    { height: 1.48, legs: 1.1, waist: 0.76, hips: 1.22, build: 1.25, shoulders: 0.82 },
    { height: 2.08, legs: 0.9, waist: 1.3, hips: 0.82, build: 0.8, shoulders: 1.22 }
  ]) {
    const figure = make(shape);
    for (const bone of Object.values(figure.bones)) bone.setRotation(0, 0, 0);
    figure.object.updateWorldMatrices();
    addTrim(W, figure, 2);
    const [belt, bracer, gaiter, toe] = parts(figure);
    const mid = figure.measurements;
    const check = (inner, outer, y, filter) => {
      const a = outline(inner, y, [0, 0, 0], filter);
      const b = outline(outer, y, outer.parent.getWorldPosition(), () => true);
      assert.ok(
        a.every((v, i) => v < b[i]),
        [JSON.stringify(shape), inner.name, outer.name, y].join(' ') + ' ' + Math.max(...a.map((v, i) => v - b[i]))
      );
    };
    for (const f of [0.085, 0.135, 0.18])
      check(figure.meshes.coat, belt, mid.hipY + (mid.shoulderY - mid.hipY) * f, (x, panel) => panel < 2);
    const forearm = figure.bones.foreArmL.getWorldPosition();
    for (const f of [0.565, 0.715, 0.87])
      check(figure.meshes.coat, bracer, forearm[1] + figure.bones.handL.position[1] * f, (x, panel) => panel === 2);
    // The replacement ankle must be slimmer than the hidden cylindrical boot.
    const level = 0.09 + 0.02 * mid.strideScale;
    const old = outline(figure.meshes.boots, level, [0, 0, 0], x => x > 0);
    const fresh = outline(gaiter, level, gaiter.parent.getWorldPosition(), () => true);
    assert.equal(figure.meshes.boots.visible, false);
    assert.ok(fresh[0] + fresh[8] < old[0] + old[8] - 0.005);
    for (const h of [0.065, 0.14, 0.21]) check(figure.meshes.trousers, gaiter, 0.09 + h * mid.strideScale, x => x > 0);
    const p = toe.geometry.getAttribute('position').data;
    for (let i = 1; i < p.length; i += 3) assert.ok(p[i] + mid.ankleY >= 0);
    W.disposeSubtree3D(figure.object);
  }
});
test('Foot is continuous from heel to rounded toe with a flat sole and a rising instep', () => {
  const figure = make({ height: 1.66 });
  for (const bone of Object.values(figure.bones)) bone.setRotation(0, 0, 0);
  addTrim(W, figure, 0);
  const ankle = figure.bones.footL;
  const gaiter = byName(figure.bones.shinL, 'gaiterL');
  const shoe = byName(ankle, 'toecapL');
  const p = shoe.geometry.getAttribute('position').data;
  const station = z => {
    const points = [];
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 2] - z) < 0.005) points.push([p[i], p[i + 1] + 0.09]);
    }
    return {
      height: Math.max(...points.map(q => q[1])),
      width: Math.max(...points.map(q => q[0])) - Math.min(...points.map(q => q[0])),
      sole: Math.min(...points.map(q => q[1]))
    };
  };
  const heel = station(-0.029),
    arch = station(0.05),
    ball = station(0.133),
    toe = station(0.194);
  assert.ok(heel.width > 0.075 && ball.width > 0.095 && toe.width < ball.width * 0.72);
  assert.ok(arch.height > 0.1 && ball.height < 0.07 && toe.height < ball.height);
  assert.ok(heel.sole < 0.003 && ball.sole < 0.003 && toe.sole > ball.sole);
  const axis = gaiter.getWorldPosition();
  const bounds = mesh => {
    const v = mesh.geometry.getAttribute('position').data;
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity],
      point = [0, 0, 0];
    for (let k = 0; k < v.length; k += 3) {
      mesh.localToWorld(point, v.subarray(k, k + 3));
      for (let d = 0; d < 3; d++) {
        min[d] = Math.min(min[d], point[d]);
        max[d] = Math.max(max[d], point[d]);
      }
    }
    return { min, max };
  };
  const shin = bounds(gaiter);
  for (const angle of [-0.38, 0, 0.4]) {
    ankle.setRotation(angle, 0, 0);
    figure.object.updateWorldMatrices();
    assert.deepEqual(gaiter.getWorldPosition(), axis);
    const foot = bounds(shoe);
    // A separation of the two volumes would leave an open ankle at this bend.
    for (const d of [0, 1, 2]) {
      const overlap = Math.min(shin.max[d], foot.max[d]) - Math.max(shin.min[d], foot.min[d]);
      assert.ok(overlap > 0.024);
    }
    const local = shoe.localToWorld([0, 0, 0], [0, 0, 0]);
    assert.deepEqual(Array.from(local), Array.from(ankle.getWorldPosition()));
  }
  W.disposeSubtree3D(figure.object);
});

test('Sash encloses all four fitted coats and shoulder details share the posed skeleton', () => {
  for (let id = 0; id < 4; id++) {
    const { shape } = makeIdentity({ id });
    const figure = make(shape),
      { map } = fitBodyShape(shape, { tailored: true });
    const p = design(id);
    p.longCoat = true;
    const { meshes } = compile(g => robes(g, p));
    addTrim(W, figure, id);
    const [belt, ...rest] = parts(figure);
    const toRest = (x, y, z) => (map ? map('trunk', [x, y, z]) : [x, y, z]);
    const origin = [0, figure.measurements.hipY, 0];
    const heights = [1.035, 1.037, 1.048, 1.061, 1.069, 1.083];
    const widths = heights.map(y => outline(belt, toRest(0, y, 0)[1], origin, () => true));
    const checked = heights.map(() => 0);
    for (const { data } of meshes) {
      const n = data.positions;
      for (let i = 0; i < n.length; i += 3) {
        const y = 1.709 + n[i + 1] / 1000;
        for (let j = 0; j < heights.length; j++) {
          if (Math.abs(y - heights[j]) > 0.0045) continue;
          const [x, , z] = toRest(n[i] / 1000, y, n[i + 2] / 1000);
          for (let k = 0; k < 16; k++) {
            const a = (k * Math.PI) / 8;
            assert.ok(x * Math.cos(a) + z * Math.sin(a) < widths[j][k], 'tunic protrusion ' + [id, y, k]);
          }
          checked[j]++;
        }
      }
    }
    assert.ok(checked.every(n => n > 0));
    for (const mesh of [belt, ...rest.slice(-2)]) {
      assert.equal(mesh.skeleton, figure.skeleton);
      const weights = mesh.geometry.getAttribute('weights').data;
      const joints = mesh.geometry.getAttribute('joints').data;
      assert.ok(joints.every(j => j < figure.skeleton.bones.length));
      for (let i = 0; i < weights.length; i += 4) assert.ok(Math.abs(weights[i] + weights[i + 1] - 1) < 1e-6);
      if (mesh !== belt) {
        const v = mesh.geometry.getAttribute('position').data;
        for (let i = 0; i < v.length; i += 3) {
          assert.ok(v[i + 1] + mesh.bindMatrix[13] < figure.measurements.headY - 0.067);
          assert.ok(Math.abs(v[i] + mesh.bindMatrix[12]) < figure.measurements.shoulderWidth / 2 + 0.081);
        }
      }
    }
    figure.bones.spine1.setRotation(0.34, 0.08, 0);
    figure.bones.upperArmR.setRotation(-0.75, 0, 0);
    figure.object.updateWorldMatrices();
    figure.skeleton.update(3);
    assert.ok(figure.skeleton.boneMatrices.every(Number.isFinite));
    W.disposeSubtree3D(figure.object);
  }
});
