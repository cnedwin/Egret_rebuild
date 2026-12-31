// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { buildLoftDisplay, loftModels } from '../../examples/open-world/loft.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const point = (array, i) => Array.from(array.subarray(i * 3, i * 3 + 3));
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];

// Weld coincident positions for this check only. Every edge must occur once in each direction,
// including where the actual buffers split normals or texture coordinates.
function closed(geometry) {
  const p = geometry.getAttribute('position').data,
    n = geometry.getAttribute('normal').data;
  const indices = geometry.index.data,
    edges = new Map();
  let volume = 0;
  for (let i = 0; i < geometry.vertexCount; i++) assert.ok(Math.abs(Math.hypot(...point(n, i)) - 1) < 1e-5);
  for (let i = 0; i < indices.length; i += 3) {
    const ids = Array.from(indices.subarray(i, i + 3));
    const [a, b, c] = ids.map(k => point(p, k));
    const normal = cross(sub(b, a), sub(c, a));
    assert.ok(Math.hypot(...normal) > 0);
    assert.ok(ids.reduce((sum, k) => sum + dot(normal, point(n, k)), 0) > 0);
    volume += dot(a, normal);
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a]
    ]) {
      const key = from.join(',') + '>' + to.join(',');
      assert.ok(!edges.has(key));
      edges.set(key, to.join(',') + '>' + from.join(','));
    }
  }
  assert.ok(volume > 0);
  for (const other of edges.values()) assert.ok(edges.has(other));
}

test('the sack, jar with a recessed lip and folded hull close within their triangle budgets', () => {
  const models = loftModels();
  const triangles = models.map(({ sections, options }) => {
    const mesh = W.createLoftGeometry3D(sections, options);
    closed(mesh);
    return mesh.index.count / 3;
  });
  assert.deepEqual(triangles, [104, 476, 356]);
  const merged = buildLoftDisplay(W);
  assert.equal(merged.index.count, 936 * 3);
  const recorder = recordingGL(),
    renderer = createWebGL2Renderer3D({ canvas: recorder.canvas, antialias: false });
  try {
    const scene = new W.Scene3D(),
      camera = W.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.01, far: 100 });
    camera.setPosition(0, 0, 4);
    scene.addChild(new W.Mesh3D(merged, W.createStandardMaterial3D({ vertexColors: true })));
    renderer.render(scene, camera);
    const { draws, refusals } = recorder.take();
    assert.deepEqual(refusals, []);
    assert.equal(draws.length, 1);
    assert.equal(draws[0].count, 936 * 3);
  } finally {
    renderer.dispose();
  }
});

test('a UV seam stays smooth, a crease splits normals, and colours survive placement', () => {
  const first = { center: [0, 0, 0], radius: [2, 1], colors: [0x804020, 0xff0000, 0x00ff00, 0x0000ff], v: -1 };
  const sections = [
    first,
    { center: [0, 1, 0], radius: [2, 1], hard: true, v: 2 },
    { center: [0.2, 2, 0.4], radius: 1 }
  ];
  const builder = W.createGeometryBuilder3D();
  assert.equal(W.appendLoft3D(builder, sections, { segments: 4, caps: 'none' }, { position: [3, 0, 0] }), builder);
  assert.equal(builder.parts, 1);
  const g = builder.build(),
    p = g.getAttribute('position').data,
    n = g.getAttribute('normal').data;
  const uv = g.getAttribute('uv').data,
    color = g.getAttribute('color').data;
  assert.equal(g.vertexCount, 20);
  assert.deepEqual(point(p, 0), [5, 0, 0]);
  assert.deepEqual(point(p, 0), point(p, 4));
  assert.deepEqual(point(n, 0), point(n, 4));
  assert.deepEqual(point(color, 0), W.linearColor3D(0x804020).map(Math.fround));
  assert.deepEqual(point(color, 1), [1, 0, 0]);
  assert.deepEqual(point(color, 4), point(color, 0));
  assert.deepEqual([uv[0], uv[1], uv[8], uv[9], uv[11]], [0, -1, 1, -1, 2]);
  assert.deepEqual(point(p, 5), point(p, 10));
  assert.notDeepEqual(point(n, 5), point(n, 10));
  assert.equal(builder.parts, 0);
});

const square = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1]
];
const prism = [
  { center: [0, 0, 0], contour: square },
  { center: [0, 0, 1], contour: square }
];
test('caps are optional and corners can be split across the UV seam or within a row', () => {
  for (const [caps, count] of [
    ['none', 8],
    ['start', 10],
    ['end', 10],
    ['both', 12]
  ]) {
    const g = W.createLoftGeometry3D(prism, { axis: 'z', hardCorners: [0, 1], caps });
    assert.equal(g.index.count / 3, count);
    const n = g.getAttribute('normal').data;
    assert.notDeepEqual(point(n, 0), point(n, 5));
    assert.notDeepEqual(point(n, 1), point(n, 2));
    if (caps === 'both') closed(g);
  }
  const builder = W.createGeometryBuilder3D().add(W.createBoxGeometry3D({}));
  W.appendLoft3D(builder, prism, { axis: 'z' }, { scale: [-1, 1, 1], position: [4, 0, 0] });
  assert.equal(builder.parts, 2);
  closed(builder.build());
});

test('invalid sections cannot leave a partly appended shape', () => {
  const invalid = { code: 'WORLD3D_INPUT_INVALID' },
    builder = W.createGeometryBuilder3D();
  const end = prism[1];
  for (const row of [
    { radius: 0 },
    { radius: [1, Infinity] },
    { contour: square, radius: 1 },
    {
      contour: [
        [0, 0],
        [1, 0],
        [1, 0],
        [0, 1]
      ]
    },
    { contour: square.slice().reverse() },
    {
      contour: [
        [0, 0],
        [2, 0],
        [0, 2],
        [1, -1]
      ]
    },
    { radius: 1, colors: [0xffffff] },
    { radius: 1, color: [1, NaN, 0] },
    { radius: 1, v: Infinity },
    { radius: 1, center: [1e20, 0, 0] }
  ]) {
    assert.throws(() => W.appendLoft3D(builder, [{ center: [0, 0, 0], ...row }, end], { axis: 'z' }), invalid);
  }
  assert.throws(() => W.appendLoft3D(builder, [prism[0], prism[0], end], { axis: 'z' }), invalid);
  assert.throws(() => W.appendLoft3D(builder, prism, { axis: 'z', segments: 3 }), invalid);
  assert.throws(() => W.appendLoft3D(builder, prism, { axis: 'z', segments: 257 }), { code: 'WORLD3D_BUDGET' });
  assert.equal(builder.parts, 0);
});

test('seam and crease copies can take a loft beyond 16-bit indices', () => {
  const rows = Array.from({ length: 128 }, (_, i) => ({ center: [0, i, 0], radius: 1 }));
  const g = W.createLoftGeometry3D(rows, { segments: 256, hardCorners: 'all', caps: 'none' });
  assert.equal(g.vertexCount, 65536);
  assert.ok(g.index.data instanceof Uint32Array);
  assert.equal(g.index.data.at(-1), 65535);
  const many = Array.from({ length: 257 }, (_, i) => ({ center: [0, i, 0], radius: 1 }));
  assert.throws(() => W.createLoftGeometry3D(many, { segments: 256 }), { code: 'WORLD3D_BUDGET' });
});
