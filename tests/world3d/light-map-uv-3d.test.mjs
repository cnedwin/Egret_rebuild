// SPDX-License-Identifier: Apache-2.0
// Check the actual Float32 coordinates consumed by a baker, independently of its rasterization rules.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';

const error = code => e => e instanceof W.World3DError && e.code === code;
const invalid = error('WORLD3D_INPUT_INVALID');
const budget = error('WORLD3D_BUDGET');
const uv = mesh => mesh.getAttribute('uv1').data;
const index = (mesh, i) => mesh.index?.data[i] ?? i;
const signed = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);

function triangles(mesh) {
  return Array.from({ length: mesh.drawCount / 3 }, (_, face) =>
    [0, 1, 2].map(k => {
      const i = 2 * index(mesh, face * 3 + k);
      return [uv(mesh)[i], uv(mesh)[i + 1]];
    })
  );
}

// Project both triangles onto the three edge normals of a. A shared endpoint is legal.
function separated(a, b) {
  for (let i = 0; i < 3; i++) {
    const x = a[i][1] - a[(i + 1) % 3][1],
      y = a[(i + 1) % 3][0] - a[i][0];
    const dot = p => p[0] * x + p[1] * y;
    const s = a.map(dot),
      t = b.map(dot);
    if (Math.max(...s) <= Math.min(...t) || Math.max(...t) <= Math.min(...s)) return true;
  }
  return false;
}

function audit(mesh, size, padding) {
  const faces = triangles(mesh);
  const low = padding / size - 1e-7;
  assert.ok(uv(mesh).every(v => v >= low && v <= 1 - low));
  const bounds = faces.map(points => {
    const x = points.map(p => p[0]),
      y = points.map(p => p[1]);
    return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
  });
  for (let i = 0; i < faces.length; i++) {
    assert.ok(signed(...faces[i]) > 0);
    const a = bounds[i];
    for (let j = 0; j < i; j++) {
      const b = bounds[j];
      if (a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]) continue;
      assert.ok(separated(faces[i], faces[j]) || separated(faces[j], faces[i]), 'overlap ' + i + '/' + j);
    }
  }
  return faces;
}

function sameCorners(source, result) {
  assert.equal(source.drawCount, result.drawCount);
  assert.deepEqual(source.groups, result.groups);
  for (const [name, attr] of source.attributes) {
    if (name === 'uv1') continue;
    const dest = result.getAttribute(name);
    assert.notEqual(dest.data.buffer, attr.data.buffer);
    assert.equal(dest.data.constructor, attr.data.constructor);
    assert.equal(dest.normalized, attr.normalized);
    assert.equal(dest.dynamic, attr.dynamic);
    assert.equal(dest.itemSize, attr.itemSize);
    for (let i = 0; i < source.drawCount; i++) {
      for (let k = 0; k < attr.itemSize; k++)
        assert.equal(dest.data[dest.itemSize * index(result, i) + k], attr.data[attr.itemSize * index(source, i) + k]);
    }
  }
}

test('a subdivided plane keeps one chart, its UV0 and all per-vertex data', () => {
  const source = W.createPlaneGeometry3D({ widthSegments: 9, heightSegments: 7 });
  const custom = new W.Attribute3D(
    Uint8Array.from({ length: source.vertexCount }, (_, i) => i),
    1,
    true
  );
  custom.dynamic = true;
  source.setAttribute('mask', custom);
  const old = new W.Attribute3D(new Float32Array(2 * source.vertexCount).fill(0.37), 2);
  source.setAttribute('uv1', old);
  const before = source.version,
    base = source.getAttribute('uv').data.slice();
  const output = W.createLightMapGeometry3D(source);
  assert.equal(source.version, before);
  assert.equal(source.getAttribute('uv1'), old);
  assert.notEqual(old.data.buffer, uv(output).buffer);
  assert.equal(output.vertexCount, source.vertexCount);
  sameCorners(source, output);
  assert.deepEqual(output.getAttribute('uv').data, base);
  assert.deepEqual(output.index.data, source.index.data);
  const faces = audit(output, 256, 2);
  assert.ok(faces.reduce((sum, face) => sum + signed(...face) / 2, 0) > 0.9);
  output.getAttribute('uv').data.fill(0);
  output.dispose();
  assert.deepEqual(source.getAttribute('uv').data, base);
  assert.equal(source.isDisposed, false);
});

test('a tilted and scaled box has six padded islands with matching world texel density', () => {
  const source = W.createBoxGeometry3D({ width: 2, height: 1, depth: 3 });
  const q = W.quatFromEuler([], 0.91, -0.36, 0.6);
  const matrixWorld = W.mat4Compose([], [2e8, -0.25, 4], q, [-3, 2, 1]);
  const size = 193,
    padding = 3;
  const output = W.createLightMapGeometry3D(source, { size, padding, matrixWorld });
  const faces = audit(output, size, padding);
  sameCorners(source, output);
  assert.equal(output.vertexCount, 24);
  const boxes = [];
  const area = [6, 6, 18, 18, 12, 12];
  let density;
  for (const { start, count, materialIndex } of output.groups) {
    const pair = faces.slice(start / 3, (start + count) / 3);
    const x = pair.flat().map(p => p[0] * size),
      y = pair.flat().map(p => p[1] * size);
    const bounds = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
    for (const [x0, y0, x1, y1] of boxes) {
      const gap = Math.max(x0 - bounds[2], bounds[0] - x1, y0 - bounds[3], bounds[1] - y1);
      assert.ok(gap >= 2 * padding - 1e-4);
    }
    boxes.push(bounds);
    const ratio = pair.reduce((sum, face) => sum + signed(...face) / 2, 0) / area[materialIndex];
    density ??= ratio;
    assert.ok(Math.abs(ratio / density - 1) < 1e-5);
  }
  assert.equal(boxes.length, 6);
  matrixWorld[12] = 0;
  assert.deepEqual(uv(W.createLightMapGeometry3D(source, { size, padding, matrixWorld })), uv(output));
});

test('faceted rock prototypes split only at chart seams and unwrap deterministically', () => {
  for (const kind of ['granite', 'sandstone', 'cobble', 'basalt']) {
    const source = W.createRockGeometry3D({ kind, detail: 2, seed: 93 });
    const output = W.createLightMapGeometry3D(source, { size: 128 });
    audit(output, 128, 2);
    assert.ok(output.vertexCount > source.vertexCount && output.vertexCount < source.drawCount / 2);
    assert.equal(source.getAttribute('uv1'), undefined);
    sameCorners(source, output);
    const next = W.createLightMapGeometry3D(source, { size: 128 });
    assert.deepEqual(uv(next), uv(output));
    assert.deepEqual(next.index.data, output.index.data);
  }
});

test('unindexed neighbours can share a chart while coincident faces use separate texels', () => {
  const triangle = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  const plain = W.createGeometry3D({ positions: [...triangle, 1, 0, 0, 1, 1, 0, 0, 1, 0] });
  const mesh = W.createLightMapGeometry3D(plain, { size: 8, padding: 2 });
  const [a, b] = audit(mesh, 8, 2);
  assert.deepEqual(a[1], b[0]);
  assert.deepEqual(a[2], b[2]);
  sameCorners(plain, mesh);
  assert.equal(mesh.index, undefined);
  const together = W.createGeometry3D({ positions: [...triangle, ...triangle] });
  const boxes = audit(W.createLightMapGeometry3D(together, { size: 12, padding: 2 }), 12, 2);
  for (const [p, q, r] of boxes) {
    const u = (p[0] + q[0] + r[0]) * 4,
      v = (p[1] + q[1] + r[1]) * 4;
    assert.ok(Math.abs((u % 1) - 0.5) < 1e-5 && Math.abs((v % 1) - 0.5) < 1e-5);
  }
});

test('invalid geometry and insufficient atlas space fail without changing the source', () => {
  const source = W.createBoxGeometry3D();
  const before = source.version;
  for (const options of [{ size: 0 }, { padding: -1 }, { size: 8.5 }, { matrixWorld: Array(16).fill(0) }])
    assert.throws(() => W.createLightMapGeometry3D(source, options), invalid);
  for (const options of [{ size: 8, padding: 2 }, { size: 2049 }, { padding: 33 }])
    assert.throws(() => W.createLightMapGeometry3D(source, options), budget);
  assert.equal(source.version, before);
  assert.equal(source.getAttribute('uv1'), undefined);
  source.addGroup(1, 3);
  assert.throws(() => W.createLightMapGeometry3D(source), invalid);
  source.clearGroups();
  const tiny = W.createGeometry3D({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 3, 1e-8, 0, 3, 0, 1e-8, 3] });
  assert.throws(() => W.createLightMapGeometry3D(tiny), budget);
  const flat = W.createGeometry3D({ positions: [0, 0, 0, 1, 0, 0, 2, 0, 0] });
  assert.throws(() => W.createLightMapGeometry3D(flat), invalid);
  const lines = W.createGeometry3D({ positions: [0, 0, 0, 1, 1, 1], topology: 'lines' });
  assert.throws(() => W.createLightMapGeometry3D(lines), invalid);
  source.setAttribute('weights', new W.Attribute3D(new Float32Array(4 * source.vertexCount), 4));
  assert.throws(() => W.createLightMapGeometry3D(source), invalid);
  source
    .removeAttribute('weights')
    .setMorphTargets([{ name: 'bend', position: new Float32Array(3 * source.vertexCount) }]);
  assert.throws(() => W.createLightMapGeometry3D(source), invalid);
  source.dispose();
  assert.throws(() => W.createLightMapGeometry3D(source), error('WORLD3D_DISPOSED'));
});

test('the CPU baker accepts the second UV set on every rock family and detail level', () => {
  for (const kind of ['granite', 'sandstone', 'cobble', 'basalt']) {
    for (const detail of [0, 1, 2, 3]) {
      const size = detail % 2 ? 256 : 128;
      const source = W.createRockGeometry3D({ kind, detail, seed: 93 });
      if (detail === 3) assert.throws(() => W.createLightMapGeometry3D(source, { size: 8 }), budget);
      const mapped = W.createLightMapGeometry3D(source, { size, padding: 2 });
      const material = W.createRockMaterial3D({ kind });
      const rock = new W.Mesh3D(mapped, material);
      const baked = W.bakeLightMap3D(rock, rock, { size, padding: 2, rays: 1, bounces: 0 });
      try {
        assert.equal(baked.texture.channel, 1);
        assert.equal(baked.triangleCount, source.drawCount / 3);
        assert.equal(baked.rayCount, baked.coveredTexels);
        assert.ok(baked.coveredTexels > (size * size) / 5);
        assert.ok(baked.paddedTexels > 0);
        assert.ok(baked.coveredTexels + baked.paddedTexels <= size * size);
      } finally {
        baked.texture.dispose();
        material.dispose();
        mapped.dispose();
        source.dispose();
      }
    }
  }
});
