// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  Geometry3D,
  createBoxGeometry3D,
  createCylinderGeometry3D,
  createGeometryBuilder3D,
  createPlaneGeometry3D,
  createSphereGeometry3D,
  simplifyGeometry3D
} from '@egret/engine/world3d';
import { compareLodSilhouettes, simplifyStaticLod } from '../../tools/adaptive-lod.mjs';

function portal({ bar = 0, closed = false, n = 3 } = {}) {
  const builder = createGeometryBuilder3D();
  const block = createBoxGeometry3D({ widthSegments: n, heightSegments: n, depthSegments: n });
  for (const x of [-0.375, 0.375]) builder.add(block, { position: [x, 0, 0], scale: [0.25, 1, 0.2] });
  for (const y of [-0.45, 0.45]) builder.add(block, { position: [0, y, 0], scale: [0.5, 0.1, 0.2] });
  if (bar) builder.add(block, { scale: [bar, 0.8, 0.1] });
  if (closed) builder.add(block, { scale: [0.5, 0.8, 0.1] });
  block.dispose();
  return builder.build();
}

const probes = [
  { axis: 'z', point: [0, 0, 0], covered: true },
  { axis: 'z', point: [0.12, 0, 0], covered: false }
];

test('A two-pixel bar, an opening and a shifted edge need more than a whole-view score', () => {
  const frame = portal({ bar: 0.018 });
  const removed = compareLodSilhouettes(frame, portal(), probes);
  const front = removed.views[2];
  assert.deepEqual(
    removed.views.map(v => v.axis),
    ['x', 'y', 'z']
  );
  assert.deepEqual(
    removed.views.slice(0, 2).map(v => v.iou),
    [1, 1]
  );
  assert.deepEqual([front.lost, front.gained, front.source.holes, front.candidate.holes], [200, 0, 2, 1]);
  assert.ok(removed.minIou > 0.97);
  assert.equal(removed.preserved, false);
  assert.deepEqual(front.changedProbes, [0]);
  const filled = compareLodSilhouettes(frame, portal({ closed: true }), probes);
  assert.equal(filled.preserved, false);
  assert.deepEqual(filled.views[2].changedProbes, [1]);
  assert.equal(filled.views[2].candidate.holes, 0);
  const wider = portal({ bar: 0.04 });
  const edge = { axis: 'z', point: [0.013, 0, 0], covered: false };
  assert.equal(compareLodSilhouettes(frame, wider).preserved, true);
  const local = compareLodSilhouettes(frame, wider, [edge]);
  assert.deepEqual(local.views[2].changedProbes, [0]);
  assert.equal(local.preserved, false);
  assert.throws(() => compareLodSilhouettes(frame, wider, [{ ...edge, covered: true }]), RangeError);
  const reduced = simplifyStaticLod(frame, { triangles: 24, minIou: 1, probes });
  assert.ok(reduced.accepted && reduced.after < reduced.before);
  const last = reduced.attempts.at(-1);
  assert.equal(last.minIou, 1);
  assert.equal(last.preserved, true);
  assert.equal(last.views[2].candidate.holes, 2);
});

test('A thin rod and a curved shield retry with denser budgets from the same original mesh', () => {
  const rod = createCylinderGeometry3D({
    radiusTop: 0.02,
    radiusBottom: 0.02,
    height: 1,
    radialSegments: 16,
    heightSegments: 12
  });
  const shield = createGeometryBuilder3D()
    .add(createSphereGeometry3D(), { scale: [1, 1, 0.2] })
    .build();
  for (const source of [rod, shield]) {
    const positions = source.getAttribute('position').data.slice();
    const indices = source.index.data.slice();
    const refused = simplifyStaticLod(source, { triangles: 8, minIou: 0.98, maxRetries: 0 });
    assert.equal(refused.accepted, false);
    assert.equal(refused.geometry, source);
    assert.equal(refused.attempts.length, 1);
    assert.ok(refused.attempts[0].minIou < 0.98);
    const result = simplifyStaticLod(source, { triangles: 8, minIou: 0.98 });
    assert.equal(result.accepted, true);
    assert.ok(result.after < result.before);
    assert.ok(result.attempts.length > 1 && result.attempts.length <= 5);
    const final = result.attempts.at(-1);
    assert.ok(final.minIou >= 0.98 && final.preserved);
    assert.ok(result.after > refused.attempts[0].after);
    const direct = simplifyGeometry3D(source, { triangles: final.target });
    assert.deepEqual(result.geometry.index.data, direct.geometry.index.data);
    for (const [name, attribute] of direct.geometry.attributes)
      assert.deepEqual(result.geometry.getAttribute(name).data, attribute.data);
    assert.deepEqual(source.getAttribute('position').data, positions);
    assert.deepEqual(source.index.data, indices);
    result.geometry.dispose();
    direct.geometry.dispose();
    assert.equal(source.isDisposed, false);
  }
});

test('Unresolved views cannot qualify and the retry cap preserves the borrowed source', () => {
  const plane = createPlaneGeometry3D({ widthSegments: 4, heightSegments: 4 });
  const result = simplifyStaticLod(plane, { triangles: 8, minIou: 0 });
  assert.equal(result.accepted, false);
  assert.equal(result.attempts.length, 5);
  assert.ok(result.attempts.every(a => !a.preserved && a.minIou === 0));
  assert.equal(result.after, result.before);
  assert.equal(result.geometry, plane);
  const source = createSphereGeometry3D();
  const original = simplifyStaticLod(source, { triangles: source.index.count / 3 });
  assert.equal(original.geometry, source);
  assert.equal(original.attempts.length, 0);
  for (const option of [{ triangles: 0 }, { maxRetries: 5 }, { maxRetries: -1 }, { minIou: NaN }, { maxError: -1 }])
    assert.throws(() => simplifyStaticLod(source, { triangles: 8, ...option }), RangeError);
});

test('An empty simplification retries and keeps the borrowed source alive', () => {
  // Two folded triangles with both windings. Collapsing their shared edge removes every face.
  const source = new Geometry3D()
    .setAttribute('position', new Attribute3D(new Float32Array([0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 1]), 3))
    .setIndex([0, 1, 2, 2, 1, 0, 1, 0, 3, 3, 0, 1]);
  const empty = simplifyGeometry3D(source, { triangles: 1 }).geometry;
  try {
    assert.equal(empty.drawCount, 0);
    assert.throws(() => compareLodSilhouettes(source, empty), TypeError);
    assert.throws(() => simplifyStaticLod(empty, { triangles: 1 }), TypeError);
    const result = simplifyStaticLod(source, { triangles: 1, minIou: 0 });
    assert.equal(result.accepted, false);
    assert.equal(result.geometry, source);
    assert.equal(source.isDisposed, false);
    assert.equal(result.after, 4);
    assert.deepEqual(
      result.attempts.map(a => [a.target, a.after]),
      [
        [1, 0],
        [3, 0]
      ]
    );
    for (const attempt of result.attempts) {
      assert.equal(attempt.preserved, false);
      assert.equal(attempt.minIou, 0);
      assert.ok(attempt.views.every(v => v.lost > 0 && v.intersection === 0 && v.candidate.parts === 0));
    }
  } finally {
    empty.dispose();
    source.dispose();
  }
});

test('The static tool refuses deformed, grouped, dynamic and invalid meshes', () => {
  const simplify = geometry => simplifyStaticLod(geometry, { triangles: 8 });
  assert.throws(() => simplify(createBoxGeometry3D()), TypeError);
  const source = createSphereGeometry3D();
  const count = source.vertexCount;
  source.setMorphTargets([{ position: new Float32Array(3 * count) }]);
  assert.throws(() => simplify(source), TypeError);
  source.setMorphTargets([]);
  for (const name of ['weights', 'joints']) {
    source.setAttribute(name, new Attribute3D(new Float32Array(4 * count), 4));
    assert.throws(() => simplify(source), TypeError);
    source.removeAttribute(name);
  }
  source.index.dynamic = true;
  assert.throws(() => simplify(source), TypeError);
  source.index.dynamic = false;
  source.index.data[0] = count;
  assert.throws(() => simplify(source), TypeError);
});
