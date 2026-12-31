// SPDX-License-Identifier: Apache-2.0
// Public World3D objects, CPU poses and debug geometry. No raster claims.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { createContactCheck } from '../../examples/open-world/atelier/contact.mjs';
import { createContactStudy } from '../../examples/open-world/atelier/contact-study.mjs';

function close(a, b) {
  assert.ok(Math.abs(a - b) < 1e-5, a + ' versus ' + b);
}

test('thumb covers the mark then clears it, both grips and the cuff survive all four clips', t => {
  const study = createContactStudy(W, { debug: true });
  t.after(() => study.dispose());
  study.object.setPosition(2, 1, -3).setScale(1.25).setRotation(0, 0.7, 0);
  const { check } = study;
  assert.ok(check.report().every(r => r.status === 'untested'));
  let count = 0;
  for (let step; (step = study.pose()); ) {
    assert.ok(check.sample(step) > 0);
    count++;
  }
  assert.equal(count, 120);
  const rows = check.report();
  assert.equal(rows.length, 14);
  for (const row of rows) {
    assert.equal(row.status, 'passed', JSON.stringify(row));
    assert.ok(study.cameras[row.camera]);
    assert.equal(row.worst.deviation, 0);
    assert.equal(row.worst.time, row.worst.frame / 30);
  }
  const byId = id => rows.find(row => row.id === id);
  assert.deepEqual(byId('cover').longest, { first: 0, last: 11, frames: 12 });
  assert.equal(byId('cover').contactFrames, 12);
  assert.ok(byId('depth').minGap > -0.002 && byId('depth').maxGap < 0.009);
  assert.equal(byId('release').samples, 9);
  assert.equal(byId('release').contactFrames, 0);
  assert.ok(byId('release').minGap > 0.02);
  for (const id of ['staff-right', 'tube-right', 'tube-left', 'return-right']) {
    assert.equal(byId(id).longest.frames, 30);
  }
  for (const action of ['seal', 'staff', 'tube', 'return']) assert.equal(byId(action + '-cuff').samples, 30);
  assert.equal(study.object.getObjectByName('contact-cover').visible, false);
  assert.equal(study.object.getObjectByName('contact-return-cuff').visible, true);
});

test('a single inward cuff edit identifies its exact frame and restoring the vertex clears it', t => {
  const study = createContactStudy(W, { debug: true });
  t.after(() => study.dispose());
  const { check, cuff } = study;
  const wrist = cuff.restWrist;
  const { geometry } = cuff.mesh;
  const attr = geometry.getAttribute('position'),
    at = cuff.vertex * 3,
    original = attr.data.slice(at, at + 3);
  function move(point) {
    attr.data.set(point, at);
    attr.touch();
    geometry.invalidateBounds();
  }
  let last;
  for (let step; (step = study.pose()); ) {
    const fault = step.action === 'tube' && step.frame === 17;
    if (fault) move(wrist);
    try {
      check.sample(step);
      if (fault) {
        last = step;
        const line = study.object.getObjectByName('contact-tube-cuff');
        assert.ok(line.visible && line.material.color[0] > 0.9);
      }
    } finally {
      if (fault) move(original);
    }
    if (step === last) break;
  }
  const failures = check.report().filter(row => row.status === 'failed');
  assert.equal(failures.length, 1);
  const [bad] = failures;
  assert.equal(bad.id, 'tube-cuff');
  assert.equal(bad.camera, 'tube');
  assert.equal(bad.worst.frame, 17);
  assert.equal(bad.violations, 1);
  assert.ok(bad.worst.deviation > 0.01);
  check.reset();
  check.sample(last);
  const restored = check.report().find(row => row.id === bad.id);
  assert.equal(restored.status, 'passed');
  assert.equal(restored.worst.frame, 17);
  assert.ok(restored.worst.gap >= -restored.overlap);
  assert.deepEqual(attr.data.slice(at, at + 3), original);
});

test('a blended point matches the renderer palette under a rotated bind without spending a skeleton frame', t => {
  const parent = new W.Object3D();
  const a = parent.addChild(new W.Bone3D()).setPosition(0.2, 0.5, 0);
  const b = a.addChild(new W.Bone3D()).setPosition(0, 0.3, 0);
  const skeleton = new W.Skeleton3D([a, b]);
  const geometry = new W.Geometry3D();
  const position = [0.1, 0.6, 0.2];
  geometry.setAttribute('position', new W.Attribute3D(new Float32Array(position), 3));
  geometry.setAttribute('joints', new W.Attribute3D(new Uint16Array([0, 1, 0, 0]), 4));
  geometry.setAttribute('weights', new W.Attribute3D(new Float32Array([0.25, 0.75, 0, 0]), 4));
  const mesh = parent.addChild(new W.Mesh3D(geometry, W.createStandardMaterial3D()));
  mesh.setPosition(0.2, 0, 0.1).setRotation(0.3, -0.4, 0.5).bind(skeleton);
  const check = createContactCheck(W, {
    points: { cloth: { mesh, vertex: 0 }, wrist: { node: b } },
    rules: [{ id: 'blend', a: 'cloth', b: 'wrist', action: 'bend' }]
  });
  t.after(() => {
    check.dispose();
    W.disposeSubtree3D(parent);
  });
  parent.setPosition(-1, 2, -2).setScale(1.5);
  a.setRotation(-0.4, 0.7, 0.3);
  b.setRotation(0.15, 0, 0.65);
  const pose = b.quaternion.slice();
  check.sample({ action: 'bend', frame: 2, time: 0.2 });
  assert.equal(skeleton.version, 0);
  assert.deepEqual(b.quaternion, pose);
  parent.updateWorldMatrices();
  skeleton.update(2);
  const bind = W.vec3TransformMat4([], position, mesh.bindMatrix);
  const first = W.vec3TransformMat4([], bind, skeleton.boneMatrices),
    second = W.vec3TransformMat4([], bind, skeleton.boneMatrices.subarray(16));
  const [row] = check.report();
  first.forEach((x, i) => close(row.worst.a[i], 0.25 * x + 0.75 * second[i]));
  row.worst.a[0] = NaN;
  assert.ok(Number.isFinite(check.report()[0].worst.a[0]));
});

test('legal overlap, interrupted contact, marker ownership and a completely idle off switch', () => {
  const root = new W.Object3D().setScale(2).setPosition(3, 0, 0);
  const target = root.addChild(new W.Object3D());
  const point = root.addChild(new W.Object3D()).setPosition(0.046, 0, 0);
  let reads = 0;
  const read = point.localToWorld.bind(point);
  point.localToWorld = (...args) => {
    reads++;
    return read(...args);
  };
  const rule = {
    id: 'layer',
    action: 'bow',
    a: 'edge',
    b: 'base',
    space: root,
    metric: 'x',
    start: 0.1,
    end: 0.8,
    radius: 0.05,
    overlap: 0.005,
    contact: 0.002
  };
  const check = createContactCheck(W, {
    points: { edge: { node: point }, base: { node: target } },
    rules: [rule],
    debugRoot: root,
    enabled: false
  });
  const sample = frame => check.sample({ frame, time: frame / 10, action: 'bow' });
  assert.equal(sample(1), 0);
  assert.equal(root.children.length, 2);
  check.setEnabled(true);
  assert.equal(sample(0), 0);
  assert.equal(reads, 0);
  sample(1);
  sample(2);
  const line = root.getObjectByName('contact-layer');
  assert.ok(line.visible && !line.pickable && !line.castShadow);
  close(line.geometry.getAttribute('position').data[0], 0.046);
  check.setEnabled(false);
  assert.ok(!line.visible);
  assert.equal(sample(3), 0);
  assert.equal(reads, 2);
  check.setEnabled(true);
  sample(4);
  point.setPosition(0.04, 0, 0);
  sample(5);
  point.setPosition(0.06, 0, 0);
  sample(6);
  assert.equal(sample(8), 0);
  const [row] = check.report();
  assert.equal(row.samples, 5);
  assert.equal(row.contactFrames, 4);
  assert.deepEqual(row.longest, { first: 1, last: 2, frames: 2 });
  assert.equal(row.violations, 1);
  assert.equal(row.worst.frame, 5);
  close(row.minGap, -0.01);
  close(row.worst.deviation, 0.005);
  check.dispose();
  check.dispose();
  assert.equal(sample(7), 0);
  assert.equal(reads, 5);
  assert.ok(line.geometry.isDisposed && line.material.isDisposed);
  assert.deepEqual(root.children, [target, point]);
});

test('the widest legal grip is worst while a real lower clearance still counts', () => {
  const point = new W.Object3D();
  const common = { action: 'fit', a: 'edge', b: 'centre', max: 0.006 };
  const check = createContactCheck(W, {
    points: { edge: { node: point }, centre: { node: new W.Object3D() } },
    rules: [
      { ...common, id: 'grip' },
      { ...common, id: 'projected', metric: 'xy' },
      { ...common, id: 'layer', radius: 0.001, overlap: 0.0003 }
    ]
  });
  for (const [frame, gap] of [0.0008, 0.002, 0.001].entries()) {
    point.setPosition(gap, 0, 0);
    check.sample({ action: 'fit', frame, time: frame / 30 });
  }
  const rows = check.report();
  assert.ok(rows.every(row => row.status === 'passed'));
  assert.deepEqual(
    rows.map(row => row.worst.frame),
    [1, 1, 0]
  );
  close(rows[0].worst.gap, rows[0].maxGap);
  close(rows[2].worst.gap, rows[2].minGap);
  check.dispose();
});

test('bad point, interval and frame definitions cannot produce a passing report', () => {
  const points = { a: { node: new W.Object3D() }, b: { node: new W.Object3D() } };
  const rule = { id: 'edge', action: 'bow', a: 'a', b: 'b' };
  const make = (...rules) => createContactCheck(W, { points, rules });
  assert.throws(() => make(rule, rule), TypeError);
  assert.throws(() => make({ ...rule, a: 'missing' }), TypeError);
  assert.throws(() => make({ ...rule, overlap: -1 }), RangeError);
  assert.throws(() => make({ ...rule, start: 1, end: 1 }), RangeError);
  assert.throws(() => make({ ...rule, max: NaN }), RangeError);
  const check = make(rule);
  assert.throws(() => check.sample({ action: 'bow', frame: 1, time: NaN }), RangeError);
  assert.equal(check.report()[0].status, 'untested');
  check.dispose();
});
