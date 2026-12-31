// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import { addTrim } from '../../examples/open-world/atelier/trim.mjs';
import { tailor } from '../../examples/open-world/wardrobe.mjs';
import { createActions } from '../../examples/open-world/atelier/actions.mjs';

const make = shape => createFigure(W, { cloth: {} }, { bones: 160, triangles: 2500, shape, headless: true });
const point = node => Array.from(node.getWorldPosition());
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const shapes = [{}, { height: 1.48, legs: 0.9, shoulders: 1.22 }, { height: 2.08, legs: 1.1, shoulders: 0.82 }];

test('the second hand stays on the moving shaft, including remapped bodies and a moving parent', () => {
  for (const shape of shapes) {
    const figure = make(shape),
      b = figure.bones;
    const base = new W.Object3D().setScale(1.15).setRotation(0, -0.18, 0);
    base.addChild(figure.object);
    const actions = createActions(W, figure);
    actions.set('spear');
    actions.update(0.28);
    const start = point(actions.prop);
    assert.equal(actions.prop.parent, b.handR);
    assert.equal(actions.grip.parent, actions.prop);
    let worst = 0;
    for (let i = 0; i < 90; i++) {
      base.setRotation(0, 0.02 * i, 0).setPosition(i / 200, 0, -i / 300);
      actions.update(1 / 30);
      worst = Math.max(worst, distance(point(actions.grip), point(b.handL)), actions.handGap);
    }
    assert.ok(worst < 0.0001, 'gap ' + worst + ' at ' + shape.height);
    assert.ok(distance(start, point(actions.prop)) > 0.1);
    assert.ok(Math.abs(b.finger21L.quaternion[2]) > 0.4);
    actions.dispose();
  }
});

test('stance follows forward travel and swing clears the floor, with either gait and different legs', () => {
  for (const shape of shapes)
    for (const [kind, period] of [
      ['walk', 1.08],
      ['run', 0.68]
    ]) {
      const figure = make(shape),
        b = figure.bones;
      const actions = createActions(W, figure);
      actions.set(kind);
      actions.update(period);
      const planted = point(b.footL);
      const sole = planted[1];
      const speed = actions.speed;
      assert.ok(kind === 'run' ? speed > 1.4 : speed > 0.5 && speed < 1.2);
      let slide = 0,
        high = 0;
      for (let i = 1; i <= 90; i++) {
        const dt = period / 90;
        figure.object.setPosition(0, 0, speed * dt * i);
        actions.update(dt);
        const p = point(b.footL);
        if (i <= Math.floor(90 * (kind === 'run' ? 0.39 : 0.6))) slide = Math.max(slide, distance(p, planted));
        high = Math.max(high, p[1] - sole);
        assert.ok(p[1] >= 0.0899);
      }
      assert.ok(Math.abs(sole - 0.09) < 1e-4);
      assert.ok(slide < 0.0001, kind + ' slide ' + slide + ' at ' + shape.height);
      assert.ok(high > 0.055);
      actions.dispose();
    }
});

test('seven actions cross-fade on one rig, leave the face alone and release only their own equipment', () => {
  const figure = make({ height: 1.72 }),
    b = figure.bones;
  const face = b.head.addChild(new W.Object3D().setPosition(0, 0.04, 0));
  const before = Array.from(b.hips.position);
  const actions = createActions(W, figure);
  const props = new Set();
  const snapshots = new Set();
  for (const name of ['slash', 'work', 'spear', 'bow', 'walk', 'run', 'idle', 'slash']) {
    const from = point(b.handR);
    actions.set(name);
    actions.update(0);
    assert.ok(distance(from, point(b.handR)) < 1e-5);
    assert.equal(actions.name, name);
    if (['slash', 'work', 'spear'].includes(name)) {
      props.add(actions.prop);
      assert.equal(actions.prop.name, name);
      assert.equal(actions.prop.parent, b.handR);
    } else assert.equal(actions.prop, null);
    for (let i = 0; i < 40; i++) actions.update(1 / 60);
    if (snapshots.size < 7)
      snapshots.add(
        point(b.handR)
          .map(v => v.toFixed(3))
          .join(',')
      );
    for (const node of figure.skeleton.bones) {
      assert.ok(Math.abs(Math.hypot(...node.quaternion) - 1) < 1e-5, node.name);
    }
  }
  assert.equal(snapshots.size, 7);
  assert.equal(props.size, 3);
  assert.throws(() => actions.set('unknown'), RangeError);
  for (const dt of [NaN, -0.1, Infinity]) assert.throws(() => actions.update(dt), RangeError);
  actions.dispose();
  actions.dispose();
  assert.equal(actions.prop, null);
  assert.deepEqual(Array.from(b.hips.position), before);
  assert.equal(face.parent, b.head);
  for (const prop of props) {
    assert.ok(!prop.parent);
    for (const mesh of prop.children)
      if (mesh.geometry) {
        assert.equal(mesh.geometry.isDisposed, true);
        assert.equal(mesh.material.isDisposed, true);
      }
  }
  assert.equal(figure.meshes.coat.geometry.isDisposed, false);
  assert.throws(() => actions.update(0), /disposed/);
});
test('continuous motion on long takes and a clean handoff after an interrupted transition', () => {
  const figure = make({ height: 1.8 }),
    actions = createActions(W, figure);
  actions.set('run');
  actions.update(53.999);
  const at = point(figure.bones.footL);
  actions.update(0.002);
  assert.ok(distance(at, point(figure.bones.footL)) < 0.02, 'phase reset');
  actions.set('slash');
  actions.update(0.09);
  const pose = point(figure.bones.handR);
  actions.set('work');
  actions.update(0);
  assert.ok(distance(pose, point(figure.bones.handR)) < 1e-5);
  actions.dispose();
});

test('a throwing observer cannot strand other meshes or hold a body in the last pose', () => {
  const figure = make({}),
    at = point(figure.bones.handL);
  const actions = createActions(W, figure);
  actions.set('slash');
  const sword = actions.prop;
  sword.children[0].geometry.onDispose(() => {
    throw new Error('observer');
  });
  actions.set('spear');
  const spear = actions.prop;
  actions.update(0.4);
  assert.throws(() => actions.dispose(), AggregateError);
  assert.ok(distance(at, point(figure.bones.handL)) < 1e-5);
  assert.equal(actions.prop, null);
  for (const prop of [sword, spear])
    for (const mesh of prop.children)
      if (mesh.geometry) {
        assert.ok(mesh.geometry.isDisposed && mesh.material.isDisposed);
      }
  actions.dispose();
});
// Evaluate the actual four-influence vertex data of a figure at the origin.
// Its rest bind is identity. This check samples points, not triangle intersections.
function probe(figure, geometry, match) {
  const [p, j, w] = ['position', 'joints', 'weights'].map(k => geometry.getAttribute(k).data);
  const { bones, boneMatrices } = figure.skeleton;
  const ids = [];
  for (let i = 0; i < p.length / 3; i++) {
    const name = bones[j[i * 4]].name;
    if (match.test(name)) ids.push([i, name]);
  }
  assert.ok(ids.length);
  return visit => {
    const out = [0, 0, 0];
    for (const [i, name] of ids) {
      out.fill(0);
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        const idx = 16 * j[k];
        for (let d = 0; d < 3; d++) {
          const a = idx + d;
          out[d] +=
            w[k] *
            (p[3 * i] * boneMatrices[a] +
              p[3 * i + 1] * boneMatrices[a + 4] +
              p[3 * i + 2] * boneMatrices[a + 8] +
              boneMatrices[a + 12]);
        }
      }
      visit(out, name);
    }
  };
}
const costume = shape => createFigure(W, { cloth: {} }, { bones: 160, triangles: 42000, shape, headless: true });
test('both hands wrap a shaft without reaching its centre, and handles clear belt and bracers', () => {
  const f = costume({ height: 1.72 });
  addTrim(W, f, 0);
  const actions = createActions(W, f);
  const skin = probe(f, f.meshes.skin.geometry, /^finger/);
  const guards = [];
  f.object.traverse(node => {
    if (/^(bracer|sash)/.test(node.name)) guards.push(node);
  });
  assert.equal(guards.length, 3);
  let frame = 0;
  for (const action of ['spear', 'slash', 'work']) {
    actions.set(action);
    actions.update(0.12);
    assert.equal(actions.prop.visible, false);
    actions.update(0.15);
    const prop = actions.prop;
    assert.equal(prop.visible, true);
    const handle = prop.children[0];
    const p = handle.geometry.getAttribute('position').data;
    let radius = 0,
      lo = Infinity,
      hi = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = prop.worldToLocal([0, 0, 0], handle.localToWorld([0, 0, 0], p.subarray(i, i + 3)));
      radius = Math.max(radius, Math.hypot(x, y));
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    assert.ok(radius > 0.012);
    f.object.updateWorldMatrices();
    f.skeleton.update(frame++);
    for (const side of action === 'spear' ? ['R', 'L'] : ['R']) {
      const minimum = Array(5).fill(Infinity),
        arc = new Set();
      skin((v, joint) => {
        if (!joint.endsWith(side)) return;
        const [x, y, z] = prop.worldToLocal([0, 0, 0], v);
        if (z < lo || z > hi) return;
        const d = Math.hypot(x, y),
          id = Number(joint[6]);
        minimum[id] = Math.min(minimum[id], d);
        if (d < 0.032) arc.add(Math.floor((8 * Math.atan2(y, x)) / Math.PI));
      });
      assert.ok(arc.size >= 14, action + side + ' angular coverage ' + arc.size);
      assert.ok(
        minimum.every(d => d >= radius - 0.00015 && d <= radius + 0.002),
        action + side + ' distances ' + minimum
      );
    }
    for (let i = 0; i < 42; i++) {
      actions.update(0.065);
      for (const guard of guards) {
        const pos = guard.geometry.getAttribute('position').data;
        const v = [0, 0, 0];
        for (let k = 0; k < pos.length; k += 3) {
          guard.localToWorld(v, pos.subarray(k, k + 3));
          prop.worldToLocal(v, v);
          if (v[2] >= lo && v[2] <= hi && Math.hypot(v[0], v[1]) < radius)
            assert.fail(action + ' touches ' + guard.name);
        }
      }
    }
  }
  actions.dispose();
  W.disposeSubtree3D(f.object);
});

test('running clears both knees across the open front panels of the fitted coat and brocade', () => {
  for (const shape of [
    { height: 1.72 },
    { height: 1.48, hips: 0.82, build: 0.8 },
    { height: 2.08, legs: 1.1, hips: 1.22, build: 1.25 }
  ]) {
    const f = costume(shape);
    const actions = createActions(W, f);
    const plain = f.meshes.coat.geometry,
      brocade = tailor(W, plain);
    const fitted = tailor(W, plain, 0.32);
    const samples = [plain, brocade, fitted].map(g => probe(f, g, /^coat/));
    // The occupied radius comes from the trousers at the knee in the bind pose.
    const trousers = probe(f, f.meshes.trousers.geometry, /^shin|^thigh/);
    const knees = [f.bones.shinL, f.bones.shinR];
    f.object.updateWorldMatrices();
    f.skeleton.update(0);
    let radius = 0;
    trousers(v => {
      const [x, y, z] = knees[v[0] > 0 ? 0 : 1].worldToLocal([0, 0, 0], v);
      if (Math.abs(y) < 0.028) radius = Math.max(radius, Math.hypot(x, z));
    });
    assert.ok(radius > 0.05);
    actions.set('run');
    actions.update(0.68);
    for (let frame = 1; frame <= 24; frame++) {
      actions.update(0.68 / 24);
      f.object.updateWorldMatrices();
      f.skeleton.update(frame);
      const centres = knees.map(point);
      for (const sample of samples)
        sample(v => {
          for (const [x, y, z] of centres) {
            if ((x - v[0]) ** 2 + (y - v[1]) ** 2 + (z - v[2]) ** 2 < radius ** 2)
              assert.fail('panel inside knee at frame ' + frame + ' height ' + shape.height);
          }
        });
    }
    actions.dispose();
    brocade.dispose();
    fitted.dispose();
    W.disposeSubtree3D(f.object);
  }
});

// Directed segments give zero degrees for an extended joint. Measuring local
// quaternion magnitude would also count forearm twist as wrist flexion.
function bend(from, joint, to) {
  const centre = point(joint);
  const a = point(from).map((v, i) => centre[i] - v);
  const b = point(to).map((v, i) => v - centre[i]);
  const cos = a.reduce((sum, v, i) => sum + v * b[i], 0) / (Math.hypot(...a) * Math.hypot(...b));
  return (180 / Math.PI) * Math.acos(Math.max(-1, Math.min(1, cos)));
}

test('relaxed elbows, curved fingers and hands by the hips throughout a breathing cycle', () => {
  for (const [profile, shape] of [
    ['slender', { height: 1.72, shoulders: 0.94, waist: 0.91, legs: 1.03, build: 0.96 }],
    ['slender', { height: 1.67, shoulders: 0.92, chest: 1.04, waist: 0.93, hips: 1.07, build: 0.95 }],
    ['broad', { height: 1.82, shoulders: 1.04, waist: 0.96, legs: 1.03 }],
    ['broad', { height: 1.89, shoulders: 1.14, chest: 1.12, build: 1.09 }]
  ]) {
    const f = make(shape);
    const b = f.bones;
    const actions = createActions(W, f, { profile });
    const [near, far] = profile === 'broad' ? [0.245, 0.268] : [0.217, 0.238];
    for (let i = 0; i < 40; i++) {
      actions.update(0.1);
      const [cx, cy] = point(b.hips);
      assert.ok(Math.abs(cx) < 0.012);
      for (const side of ['L', 'R']) {
        const upper = b['upperArm' + side],
          elbow = b['foreArm' + side],
          wrist = b['hand' + side];
        const [x, y] = point(wrist);
        const offset = Math.abs(x - cx);
        assert.ok(offset >= near && offset <= far, profile + ' wrist offset ' + offset);
        assert.ok(y < cy);
        assert.ok(Math.abs(point(elbow)[0] - cx) < offset + 0.012, 'elbow flared');
        const arm = bend(upper, elbow, wrist);
        assert.ok(arm >= 12 && arm < 29);
        const finger = bend(b['finger20' + side], b['finger21' + side], b['finger22' + side]);
        assert.ok(finger >= 6 && finger <= 19);
      }
      const difference = point(b.handR)[2] - point(b.handL)[2];
      assert.ok(difference > 0.015 && difference < 0.055);
    }
    actions.dispose();
    W.disposeSubtree3D(f.object);
  }
});

test('running extends each supporting leg and held props follow the forearm without folding the wrist', () => {
  for (const shape of shapes) {
    const f = make(shape);
    const b = f.bones,
      actions = createActions(W, f);
    for (const name of ['run', 'spear', 'slash', 'work']) {
      actions.set(name);
      actions.update(0.28);
      const minimum = { L: 180, R: 180 };
      for (let i = 0; i < 90; i++) {
        actions.update(1 / 40);
        for (const side of ['L', 'R']) {
          const wrist = bend(b['foreArm' + side], b['hand' + side], b['finger20' + side]);
          assert.ok(wrist < 33, name + ' wrist ' + wrist);
          if (name === 'run') {
            const knee = bend(b['thigh' + side], b['shin' + side], b['foot' + side]);
            assert.ok(knee < 95);
            minimum[side] = Math.min(minimum[side], knee);
            assert.ok(f.measurements.hipY - point(b.hips)[1] < 0.08 * f.measurements.strideScale);
          }
        }
      }
      if (name === 'run') assert.ok(minimum.L < 20 && minimum.R < 20);
    }
    actions.dispose();
    W.disposeSubtree3D(f.object);
  }
});
