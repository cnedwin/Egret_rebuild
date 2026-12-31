// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import { tailor } from '../../examples/open-world/wardrobe.mjs';
import { addTrim } from '../../examples/open-world/atelier/trim.mjs';
import { createActions } from '../../examples/open-world/atelier/actions.mjs';

function posed(mesh) {
  const { geometry, bindMatrix: bind, skeleton } = mesh;
  const p = geometry.getAttribute('position').data;
  const w = geometry.getAttribute('weights').data;
  const j = geometry.getAttribute('joints').data;
  const m = skeleton.boneMatrices;
  return Array.from({ length: p.length / 3 }, (_, i) => {
    const x = p[i * 3] + bind[12],
      y = p[i * 3 + 1] + bind[13],
      z = p[i * 3 + 2] + bind[14];
    const v = [0, 0, 0];
    for (let k = 4 * i; k < 4 * i + 4; k++) {
      if (!w[k]) continue;
      for (let d = 0; d < 3; d++) {
        const b = j[k] * 16 + d;
        v[d] += w[k] * (x * m[b] + y * m[b + 4] + z * m[b + 8] + m[b + 12]);
      }
    }
    return v;
  });
}

// Orthographic depth along +Z. Check actual triangles in a bow, including
// the space between rings. A rest-pose radius alone misses the protrusions.
function front(mesh) {
  const points = posed(mesh);
  const idx = mesh.geometry.index.data;
  return ([x, y]) => {
    let face = -Infinity;
    for (let i = 0; i < idx.length; i += 3) {
      const a = points[idx[i]],
        b = points[idx[i + 1]],
        c = points[idx[i + 2]];
      if (x < Math.min(a[0], b[0], c[0]) || x > Math.max(a[0], b[0], c[0])) continue;
      if (y < Math.min(a[1], b[1], c[1]) || y > Math.max(a[1], b[1], c[1])) continue;
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        vx = c[0] - a[0],
        vy = c[1] - a[1];
      const det = ux * vy - uy * vx;
      if (Math.abs(det) < 1e-14) continue;
      const u = ((x - a[0]) * vy - (y - a[1]) * vx) / det;
      const v = ((y - a[1]) * ux - (x - a[0]) * uy) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) face = Math.max(face, a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
    }
    return face;
  };
}

test('The brocade stays underneath both shoulder caps and the sash as the torso bends', () => {
  const shape = { height: 1.631, shoulders: 1.06, chest: 0.96, waist: 0.97, hips: 1.06, legs: 1.03, build: 1.01 };
  const figure = createFigure(W, { cloth: {} }, { shape, headless: true, triangles: 42000, bones: 160 });
  const { object, skeleton, meshes } = figure;
  addTrim(W, figure, 1);
  const actions = createActions(W, figure, { profile: 'slender' });
  const geometry = tailor(W, meshes.coat.geometry, 0.32);
  const coat = new W.Mesh3D(geometry, meshes.coat.material);
  coat.bind(skeleton, meshes.coat.bindMatrix);
  const uv = meshes.coat.geometry.getAttribute('uv').data;
  try {
    actions.set('bow');
    for (let frame = 1; frame <= 50; frame++) {
      actions.update(1 / 40);
      if (![1, 28, 50].includes(frame)) continue;
      object.updateWorldMatrices();
      skeleton.update(frame);
      const cover = ['sash', 'mantleL', 'mantleR'].map(name => front(object.getObjectByName(name)));
      const min = [Infinity, Infinity, Infinity],
        count = [0, 0, 0];
      let panel = -1;
      const vertices = posed(coat);
      for (let i = 1; i < vertices.length; i++) {
        const v = uv[i * 2 + 1] / 2;
        if (v < uv[i * 2 - 1] / 2) panel++;
        if (panel < 0) continue;
        const p = vertices[i];
        // Front of the cinched skirt and the exposed half of each sleeve.
        // The opposite half tucks into the tunic, behind the adjoining panel.
        if (panel === 0) {
          if (v > 0.085 || Math.abs(p[0]) > 0.115 || p[2] < 0) continue;
        } else if (v > 0.18 || (panel === 1 ? uv[2 * i] > 0.5 : uv[2 * i] < 0.5)) continue;
        const gap = cover[panel](p) - p[2];
        count[panel]++;
        min[panel] = Math.min(min[panel], gap);
      }
      for (const [i, part] of ['sash', 'left mantle', 'right mantle'].entries()) {
        assert.ok(count[i] > 40, 'expected visible garment samples');
        assert.ok(min[i] > 0.001, part + ' clearance at frame ' + frame + ' was ' + min[i]);
      }
    }
  } finally {
    actions.dispose();
    geometry.dispose();
    W.disposeSubtree3D(object);
  }
});

test('A short torso keeps clearance at the front of the belt during a deep bow', () => {
  const shape = { height: 1.48, shoulders: 0.82, chest: 1.28, waist: 0.76, hips: 1.22, legs: 1.1, build: 1.25 };
  const figure = createFigure(W, { cloth: {} }, { shape, headless: true, triangles: 24000, bones: 160 });
  addTrim(W, figure, 1);
  const actions = createActions(W, figure, { profile: 'slender' });
  try {
    actions.set('bow');
    for (let i = 0; i < 50; i++) actions.update(1 / 40);
    figure.object.updateWorldMatrices();
    figure.skeleton.update(50);
    checkHardware(figure.object.getObjectByName('sash'));
    const { spine1, spine2, spine3, hips } = figure.bones;
    const angle = bone => 2 * Math.atan2(bone.quaternion[0], bone.quaternion[3]);
    assert.ok(angle(spine1) + angle(spine2) + angle(spine3) > 0.7);
    assert.ok(0.2 * Math.sin(angle(spine1)) < spine1.position[1]);
    const pants = figure.meshes.trousers.geometry;
    const joints = pants.getAttribute('joints').data;
    const weights = pants.getAttribute('weights').data;
    const top = pants.getAttribute('position').data[1];
    assert.equal(figure.skeleton.bones[joints[0]], hips);
    assert.equal(figure.skeleton.bones[joints[1]], spine1);
    const expected = (top - figure.measurements.hipY) / spine1.position[1];
    assert.ok(Math.abs(weights[1] - expected) < 1e-5);
  } finally {
    actions.dispose();
    W.disposeSubtree3D(figure.object);
  }
});

// Each stone is a seven-ring ellipsoid. Compare the same point on either side of
// its equator. The front of a folded gem can flip even when the cloth stays clear.
function checkHardware(sash) {
  const points = posed(sash);
  const rest = sash.geometry.getAttribute('position').data;
  function upright(first, sides, part) {
    const a = first + 2 * sides,
      b = first + 4 * sides;
    const height = rest[3 * b + 1] - rest[3 * a + 1];
    const delta = points[b].map((v, i) => v - points[a][i]);
    assert.ok(height > 0 && delta[1] > 0, part + ' turned upside down');
    assert.ok(Math.abs(Math.hypot(...delta) / height - 1) < 0.02, part + ' changed height by more than 2%');
  }
  const gem = points.length - 7 * 12;
  const inlays = gem - 8 * 7 * 8;
  const clasp = inlays - 2 * 7 * 18;
  upright(gem, 12, 'jade');
  upright(clasp, 18, 'clasp');
  upright(clasp + 7 * 18, 18, 'lining');
  for (let i = 0; i < 8; i++) upright(inlays + i * 7 * 8, 8, 'inlay');
  for (let i = 1; i <= 17; i++) upright(clasp - i * 7 * 7, 7, 'stud');
}

test('Belt hardware keeps its shape and the short torso can still bend inside the sash', () => {
  const shape = { height: 1.48, legs: 1.1 };
  const figure = createFigure(W, { cloth: {} }, { shape, headless: true, triangles: 42000, bones: 160 });
  const { object, skeleton, meshes } = figure;
  addTrim(W, figure, 2);
  const sash = object.getObjectByName('sash');
  const actions = createActions(W, figure, { profile: 'broad' });
  const geometry = tailor(W, meshes.coat.geometry, 0.32);
  const coat = new W.Mesh3D(geometry, meshes.coat.material);
  coat.bind(skeleton, meshes.coat.bindMatrix);
  const uv = meshes.coat.geometry.getAttribute('uv').data;
  try {
    actions.set('bow');
    for (let frame = 1; frame <= 50; frame++) {
      actions.update(1 / 40);
      if (frame !== 28 && frame !== 50) continue;
      object.updateWorldMatrices();
      skeleton.update(frame);
      checkHardware(sash);
      const cover = front(sash);
      let samples = 0,
        panel = -1;
      for (const [i, p] of posed(coat).entries()) {
        const v = uv[2 * i + 1] / 2;
        if (i && v < uv[2 * i - 1] / 2) panel++;
        if (panel !== 0 || v > 0.085 || Math.abs(p[0]) > 0.115 || p[2] < 0) continue;
        assert.ok(cover(p) - p[2] > 0.001, 'brocade protrudes through the sash');
        samples++;
      }
      assert.ok(samples > 40);
    }
  } finally {
    actions.dispose();
    geometry.dispose();
    W.disposeSubtree3D(object);
  }
});
