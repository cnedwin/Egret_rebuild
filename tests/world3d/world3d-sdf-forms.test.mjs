// SPDX-License-Identifier: Apache-2.0
// Sweeps along a curve, distance functions of the author's own, and the parts of a model too thin for its mesh.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Geometry3D,
  checkSdfGeometry3D,
  createBoxGeometry3D,
  createSdfGeometry3D,
  createSdfLod3D,
  createSdfRig3D,
  linearColor3D,
  sdfBox,
  sdfCapsule,
  sdfCone,
  sdfField,
  sdfIntersect,
  sdfMirror,
  sdfSphere,
  sdfSubtract,
  sdfSweep,
  sdfTorus,
  sdfUnion,
  simplifyGeometry3D
} from '@egret/engine/world3d';
import { previewPage, thinNotes } from '../../tools/model-preview.mjs';

const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const INVALID = { code: 'WORLD3D_INPUT_INVALID' };

/** Whether every edge of the mesh is walked as often one way as the other: a surface with no hole or open rim. */
function closed(geometry) {
  const ix = geometry.index.data,
    use = new Map();
  for (let f = 0; f < ix.length; f += 3)
    for (let c = 0; c < 3; c++) {
      const a = ix[f + c],
        b = ix[f + ((c + 1) % 3)];
      const k = a < b ? a + ',' + b : b + ',' + a;
      use.set(k, (use.get(k) ?? 0) + (a < b ? 1 : -1));
    }
  return [...use.values()].every(count => count === 0);
}

/** The pieces a mesh falls into: groups of triangles that share no vertex. */
function pieces(geometry) {
  const ix = geometry.index.data,
    up = Array.from({ length: geometry.vertexCount }, (_, i) => i);
  const find = a => {
    while (up[a] !== a) a = up[a] = up[up[a]];
    return a;
  };
  for (let f = 0; f < ix.length; f += 3) {
    up[find(ix[f + 1])] = find(ix[f]);
    up[find(ix[f + 2])] = find(ix[f]);
  }
  return new Set(Array.from(ix, find)).size;
}

/** The colour a shape gives a point, as the mesh would write it before shading. */
function colorOf(shape, x, y, z) {
  const out = new Float32Array(3);
  shape.colorAt(x, y, z, out, new Float32Array([1, 1, 1]));
  return [...out];
}

/** The same numbers on every run, from 0 to 1. */
function numbers(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

/** The largest step of a field per unit of length between random points and their neighbours, in and round its box. */
function steepest(shape, tries, seed = 1) {
  const next = numbers(seed),
    b = shape.bounds,
    size = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  let most = 0;
  for (let i = 0; i < tries; i++) {
    const p = [0, 1, 2].map(a => b[a] - 0.2 * size + (b[a + 3] - b[a] + 0.4 * size) * next()),
      q = p.map(v => v + (next() - 0.5) * 0.01 * size);
    const step = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const change = Math.abs(shape.distance(...p) - shape.distance(...q));
    assert.ok(Number.isFinite(change), 'a number at ' + p);
    most = Math.max(most, change / step);
  }
  return most;
}

/** The deepest the field gets on the faces of its box: 0 when the shape keeps inside its bounds. */
function pastBounds(shape, tries, seed = 5) {
  const next = numbers(seed),
    b = shape.bounds;
  let past = 0;
  for (let i = 0; i < tries; i++) {
    const p = [0, 1, 2].map(a => b[a] + (b[a + 3] - b[a]) * next());
    p[i % 3] = i & 1 ? b[i % 3] : b[(i % 3) + 3];
    past = Math.min(past, shape.distance(...p));
  }
  return past;
}

const TAIL = [
  [0, 0.5, -0.3],
  [0, 0.45, -0.7],
  [0.2, 0.8, -1],
  [0.5, 0.7, -1.1]
];

// Break caught: a sweep whose distance is not the distance, whose radius is not that of its points, or that leaves its
// curve; a straight one that differs from the capsule it is.
test('SW01 a round sweep passes through its points with their radii, and its distance is one', () => {
  const straight = sdfSweep(
      [
        [0, 0, 0],
        [0, 1, 0]
      ],
      [0.2, 0.05]
    ),
    capsule = sdfCapsule([0, 0, 0], [0, 1, 0], 0.2, { radiusEnd: 0.05 });
  const next = numbers(1);
  for (let i = 0; i < 2000; i++) {
    const p = [next() * 2 - 1, next() * 3 - 1, next() * 2 - 1];
    assert.ok(close(straight.distance(...p), capsule.distance(...p), 1e-12), p.join());
  }
  const radii = [0.06, 0.14, 0.1, 0];
  const tail = sdfSweep(TAIL, radii);
  TAIL.forEach((p, i) =>
    assert.ok(close(tail.distance(...p), -radii[i], 1e-3), 'point ' + i + ' ' + tail.distance(...p))
  );
  assert.ok(steepest(tail, 4000) <= 1 + 1e-9, 'never overstated');
  assert.equal(pastBounds(tail, 6000), 0);
  // Against the surface itself: the nearest vertex of a fine mesh is as far as the field says.
  const mesh = createSdfGeometry3D(tail, { resolution: 128, triangles: 0, occlusion: 0 });
  assert.ok(closed(mesh));
  assert.equal(pieces(mesh), 1);
  const at = mesh.getAttribute('position').data;
  for (let i = 0; i < 60; i++) {
    const p = [next() - 0.3, next() * 1.2, next() * 1.4 - 1.4],
      d = tail.distance(...p);
    let nearest = Infinity;
    for (let v = 0; v < at.length; v += 3)
      nearest = Math.min(nearest, Math.hypot(at[v] - p[0], at[v + 1] - p[1], at[v + 2] - p[2]));
    assert.ok(Math.abs(d) <= nearest + 1e-6 && Math.abs(d) >= nearest * 0.97 - 0.01, d + ' for ' + nearest);
  }
  // The same points give the same shape, whatever becomes of the arrays afterwards.
  const points = TAIL.map(p => [...p]),
    kept = sdfSweep(points, radii),
    before = kept.distance(0.1, 0.6, -0.8);
  points[1][1] = 9;
  assert.equal(kept.distance(0.1, 0.6, -0.8), before);
  assert.equal(before, tail.distance(0.1, 0.6, -0.8));
});

// Break caught: the outside of a bend notched or knotted where the straight pieces meet.
test('SW02 a sweep bent into a ring is as even as a torus', () => {
  const around = Array.from({ length: 25 }, (_, i) => [
    0.5 * Math.cos((i / 24) * Math.PI * 1.75),
    0,
    0.5 * Math.sin((i / 24) * Math.PI * 1.75)
  ]);
  const ring = sdfSweep(around, 0.12),
    torus = sdfTorus(0.5, 0.12);
  for (let a = 0.2; a < Math.PI * 1.65; a += 0.01)
    for (let b = 0; b < Math.PI * 2; b += 0.4) {
      const r = 0.5 + 0.12 * Math.cos(b),
        p = [r * Math.cos(a), 0.12 * Math.sin(b), r * Math.sin(a)];
      assert.ok(close(ring.distance(...p), torus.distance(...p), 0.0015), a + ' ' + b + ': ' + ring.distance(...p));
    }
});

// Break caught: a flattened section that is not an ellipse, turned the wrong way, twisted along the way or bulging where
// pieces meet.
test('SW03 aspect flattens a sweep, facing turns it, and the flat side is carried along without a twist', () => {
  const strap = sdfSweep(
    [
      [0, 0, -1],
      [0, 0, 1]
    ],
    0.5,
    { aspect: 0.2, facing: [0, 1, 0] }
  );
  // Half as wide as the radius on each side, a tenth thick, and an exact ellipse between.
  for (const [p, d] of [
    [[0.5, 0, 0], 0],
    [[0, 0.1, 0], 0],
    [[0, 0, 0], -0.1],
    [[1, 0, 0], 0.5],
    [[0, -0.6, 0.3], 0.5],
    [[0.3, 0.08, 0], 0]
  ])
    assert.ok(close(strap.distance(...p), d, 1e-9), p + ' ' + strap.distance(...p));
  let nearest = Infinity;
  for (let t = 0; t < Math.PI / 2; t += 1e-4)
    nearest = Math.min(nearest, Math.hypot(0.5 * Math.cos(t) - 0.4, 0.1 * Math.sin(t) - 0.3));
  assert.ok(close(strap.distance(0.4, 0.3, 0), nearest, 1e-6));
  // Its ends are round seen from the flat side, and as thin as the rest.
  assert.ok(close(strap.distance(0, 0, 1.5), 0, 1e-9));
  const turned = sdfSweep(
    [
      [0, 0, -1],
      [0, 0, 1]
    ],
    0.5,
    { aspect: 0.2, facing: [1, 0.0, 0.7] }
  );
  assert.ok(close(turned.distance(0.1, 0, 0), 0, 1e-9) && close(turned.distance(0, 0.5, 0), 0, 1e-9));
  // Bent up and over in its own plane, the flat side stays across the bend.
  const bent = sdfSweep(
    Array.from({ length: 33 }, (_, i) => [0, Math.sin((i / 32) * Math.PI), -Math.cos((i / 32) * Math.PI)]),
    0.3,
    { aspect: 0.25, facing: [0, 0, -1] }
  );
  for (const a of [0.1, 0.5, 1, 1.7, 2.5, 3]) {
    const at = r => [0, r * Math.sin(a), -r * Math.cos(a)];
    assert.ok(
      close(bent.distance(...at(1.075)), 0, 0.002),
      'outside of the bend at ' + a + ': ' + bent.distance(...at(1.075))
    );
    assert.ok(close(bent.distance(...at(0.925)), 0, 0.002), 'inside of the bend at ' + a);
    const [, y, z] = at(1);
    assert.ok(close(bent.distance(0.3, y, z), 0, 0.002), 'side of the bend at ' + a);
  }
  // Flattened on the way, coming to a point, thicker than wide: always a distance, always inside its box.
  for (const [points, radius, options] of [
    [TAIL, [0.12, 0.2, 0.15, 0.03], { aspect: 0.3 }],
    [TAIL, [0.12, 0.2, 0.15, 0], { aspect: [1, 0.2] }],
    [TAIL, 0.1, { aspect: [0.5, 1, 1.5, 2] }],
    [
      [
        [0, 0, 0],
        [0, 0.5, 0.1],
        [0, 1, 0]
      ],
      [0, 0.3, 0],
      { aspect: 0.1, facing: [0, 0, 1] }
    ],
    [
      Array.from({ length: 20 }, (_, i) => [Math.cos(i * 0.7) * 0.3, i * 0.03, Math.sin(i * 0.7) * 0.3]),
      [0.1, 0.02],
      { aspect: 0.5 }
    ]
  ]) {
    const shape = sdfSweep(points, radius, options);
    assert.ok(steepest(shape, 4000) <= 1 + 1e-6);
    assert.equal(pastBounds(shape, 6000), 0);
    assert.ok(closed(createSdfGeometry3D(shape, { resolution: 32 })));
  }
});

// Break caught: notches across a flattened tail where the straight pieces it is made of meet while it narrows, which a
// round one does not have; and a flattened cone whose slope is left out of its distance.
test('SW06 a flattened sweep is as smooth as a round one, and its distance is as exact', () => {
  const course = [
      [0, 0.62, -0.62],
      [0, 0.6, -0.95],
      [0, 0.72, -1.28],
      [0, 1.02, -1.45],
      [0, 1.36, -1.36],
      [0, 1.58, -1.16]
    ],
    radius = [0.07, 0.13, 0.2, 0.23, 0.17, 0.02];
  // Round the outside of the bend, the way the surface looks turns with the curve, by a little at every step.
  const middle = [0, 1.25, -0.8];
  for (const aspect of [1, 0.6, 1.2, [1, 0.5]]) {
    const shape = sdfSweep(course, radius, { aspect });
    let before,
      sharpest = 0;
    for (let a = 0.1; a < 1.9; a += 0.01) {
      const way = [0, -Math.cos(a), -Math.sin(a)];
      const at = r => middle.map((m, k) => m + way[k] * r);
      // From the deepest point on the way outwards to where the body ends.
      let inside = 0.4,
        outside = 1.4;
      for (let r = 0.4; r < 1; r += 0.01) if (shape.distance(...at(r)) < shape.distance(...at(inside))) inside = r;
      for (let step = 0; step < 40; step++) {
        const r = (inside + outside) / 2;
        if (shape.distance(...at(r)) < 0) inside = r;
        else outside = r;
      }
      const [x, y, z] = at(outside),
        e = 1e-5,
        looks = Math.atan2(
          shape.distance(x, y + e, z) - shape.distance(x, y - e, z),
          shape.distance(x, y, z + e) - shape.distance(x, y, z - e)
        );
      if (before !== undefined) {
        const turn = looks - before;
        sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
      }
      before = looks;
    }
    assert.ok(sharpest < 0.1, 'aspect ' + aspect + ': the surface turns by ' + sharpest.toFixed(3) + ' in one step');
  }
  // A flattened cone is all its flattened balls: the least distance to any of them is the distance to it. On the way
  // from its flat side its nearest point is found by a search in the plane that cuts it lengthwise.
  const cone = sdfSweep(
    [
      [0, 0, 0],
      [0, 1, 0]
    ],
    [0.4, 0.1],
    { aspect: 0.25, facing: [0, 0, 1] }
  );
  for (const [y, z] of [
    [0.3, 0.3],
    [0.5, 0.12],
    [0.7, 0.05],
    [0.4, 0.02]
  ]) {
    let least = Infinity;
    for (let t = 0; t <= 1; t += 1e-4) least = Math.min(least, Math.hypot(y - t, z) - 0.25 * (0.4 - 0.3 * t));
    assert.ok(close(cone.distance(0, y, z), least, 1e-6), y + ' ' + z + ': ' + cone.distance(0, y, z) + ' ' + least);
  }
});

// Break caught: a strap that turns straight back losing its width at the turn, where the way the curve goes is read from
// two places that are one: its distance there jumped, and the mesher lost corners of the end.
test('SW07 a flattened sweep that turns straight back is as wide at the turn as before it', () => {
  const there = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 0, 0]
  ];
  const strap = sdfSweep(there, 0.4, { aspect: 0.1 });
  // Across the turn, past it, and off its flat side.
  for (const [p, d] of [
    [[1, 0, 0.6], 0.2],
    [[1, 0, -0.6], 0.2],
    [[1.24, 0, 0], 0.2],
    [[1, 0.24, 0], 0.2]
  ])
    assert.ok(close(strap.distance(...p), d, 1e-9), p + ' ' + strap.distance(...p));
  assert.ok(steepest(strap, 4000) <= 1.01);
  assert.ok(steepest(sdfSweep(there, [0.1, 0.1, 0.4], { aspect: 0.2, rotation: [0.4, 0.9, 0.2] }), 4000) <= 1.01);
});

// Break caught: the tip's colour missing, a swept cut that paints nothing, or colours that do not follow the curve.
test('SW04 colours run along a sweep from point to point', () => {
  const red = 0xc05020,
    white = 0xffffff;
  const tail = sdfSweep(TAIL, 0.1, { colors: [red, red, red, white] });
  for (const p of TAIL.slice(0, 3))
    colorOf(tail, ...p).forEach((c, k) => assert.ok(close(c, linearColor3D(red)[k], 1e-3)));
  colorOf(tail, ...TAIL[3]).forEach(c => assert.ok(close(c, 1)));
  const fade = sdfSweep(
    [
      [0, 0, 0],
      [0, 0, 0.1],
      [0, 0, 1]
    ],
    0.05,
    {
      colors: [
        [0, 0, 0],
        [1, 1, 1]
      ]
    }
  );
  for (const z of [0.1, 0.25, 0.5, 0.9]) assert.ok(close(colorOf(fade, 0.05, 0, z)[0], z, 0.02), 'by length at ' + z);
  // A group sees that it has a colour: a cut swept through a box paints what it leaves.
  const groove = sdfSubtract(
    sdfBox([1, 1, 1], { color: 0x808080 }),
    sdfSweep(
      [
        [-1, 0.5, 0],
        [1, 0.5, 0]
      ],
      0.2,
      { colors: [red, red] }
    )
  );
  colorOf(groove, 0, 0.3, 0).forEach((c, k) => assert.ok(close(c, linearColor3D(red)[k], 1e-3)));
  // Placed, turned and scaled like any other shape.
  const moved = sdfSweep(TAIL, 0.1, { color: red, at: [1, 2, 3], scale: 2 });
  assert.ok(close(moved.distance(1 + 2 * 0.2, 2 + 2 * 0.8, 3 - 2), -0.2, 2e-3));
});

// Break caught: a mistake in the points or the lists accepted in silence, or told of without saying which.
test('SW05 a sweep refuses points and lists that cannot be meant', () => {
  const two = [
    [0, 0, 0],
    [1, 0, 0]
  ];
  for (const [make, says] of [
    [() => sdfSweep([[0, 0, 0]], 0.1), /two or more/],
    [
      () =>
        sdfSweep(
          [
            [0, 0, 0],
            [0, NaN, 0]
          ],
          0.1
        ),
      /points 1/
    ],
    [
      () =>
        sdfSweep(
          [
            [0, 0, 0],
            [1, 0, 0],
            [1, 0, 0]
          ],
          0.1
        ),
      /1 and 2 are in the same place/
    ],
    [() => sdfSweep(two, 0), /every one is 0/],
    [() => sdfSweep(two, [0.1, -0.1]), /radius 1/],
    [() => sdfSweep([...two, [2, 1, 0], [3, 0, 0]], [0.1, 0.2, 0.1]), /3 values for 4 points/],
    [() => sdfSweep(two, 0.1, { aspect: 0 }), /aspect/],
    [() => sdfSweep(two, 0.1, { aspect: 0.5, facing: [1, 0, 0] }), /facing/],
    [() => sdfSweep(two, 0.1, { aspect: 0.5, facing: [0, 0, 0] }), /facing/],
    [() => sdfSweep(two, 0.1, { colors: [1, 2, 3] }), /colors/],
    [() => sdfSweep(two, 0.1, { colors: [1, 2], color: 3 }), /not both/],
    [() => sdfSweep(two, 0.1, null), /options/]
  ])
    assert.throws(make, error => error.code === 'WORLD3D_INPUT_INVALID' && says.test(error.message), String(says));
  assert.throws(
    () =>
      sdfSweep(
        Array.from({ length: 300 }, (_, i) => [i, 0, 0]),
        0.1
      ),
    { code: 'WORLD3D_BUDGET' }
  );
});

const BALL = [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5];
const ball = (x, y, z) => Math.hypot(x, y, z) - 0.5;

// Break caught: an author's function that behaves unlike the ready-made shape it equals, asked outside its box, or
// left out of a union, a cut, a mirror or a rig.
test('SF01 a distance function of your own is a shape like the others', () => {
  let outside = 0;
  const own = options =>
    sdfField(
      (x, y, z) => {
        if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 0.5) outside++;
        return ball(x, y, z);
      },
      BALL,
      options
    );
  const ready = options => sdfSphere(0.5, options);
  const other = sdfBox([1, 0.4, 0.4], { at: [0.6, 0, 0], color: 0x00ff00 });
  const make = [
    shape => shape({ color: 0xff0000 }),
    shape => sdfUnion([other, shape({ color: 0xff0000 })]),
    shape => sdfSubtract(other, shape({ color: 0xff0000 }), { smooth: 0.05 }),
    shape => sdfIntersect([sdfBox([2, 0.6, 2]), shape({ color: 0xff0000 })]),
    shape => sdfMirror(sdfUnion(shape({ color: 0xff0000, at: [0.8, 0, 0], rotation: [0.3, 0.2, 0.1], scale: 0.5 })))
  ];
  for (const model of make) {
    const [a, b] = [model(own), model(ready)].map(shape =>
      createSdfGeometry3D(shape, { resolution: 32, occlusion: 0 })
    );
    assert.ok(closed(a));
    assert.equal(a.vertexCount, b.vertexCount);
    const [p, q] = [a, b].map(g => g.getAttribute('position').data),
      [c, d] = [a, b].map(g => g.getAttribute('color').data);
    for (let i = 0; i < p.length; i++) {
      assert.ok(close(p[i], q[i], 0.004), 'position ' + p[i] + ' ' + q[i]);
      assert.ok(close(c[i], d[i], 0.05), 'colour ' + c[i] + ' ' + d[i]);
    }
  }
  assert.equal(outside, 0, 'the function is never asked beyond its bounds');
  const rig = createSdfRig3D(sdfUnion([own({}), sdfSphere(0.3, { at: [0, 0.7, 0] })]), [
    { name: 'body', at: [0, 0, 0], parts: own({}) },
    { name: 'head', parent: 'body', at: [0, 0.5, 0], parts: sdfSphere(0.3, { at: [0, 0.7, 0] }) }
  ]);
  const weights = rig.mesh.geometry.getAttribute('weights').data;
  assert.ok(weights.every(Number.isFinite));
});

// Break caught: a hole, a lost part or a flat cut far from the mistake that made it, instead of a word at the mistake.
test('SF02 a function that is not a distance is refused with the place and the number', () => {
  const wide = [-1, -1, -1, 1, 1, 1];
  let calls = 0;
  for (const [distance, bounds, options, says] of [
    [(x, y, z) => (Math.hypot(x, y, z) < 0.05 ? NaN : ball(x, y, z)), wide, {}, /NaN at \[0, 0, 0\]/],
    [(x, y, z) => ball(x / Math.hypot(x, z), y, z), wide, {}, /NaN at \[0, -1, 0\]/],
    [() => Infinity, wide, {}, /Infinity at/],
    [() => {}, wide, {}, /nothing at/],
    [() => '1', wide, {}, /a string at/],
    [async () => 1, wide, {}, /an object at/],
    [(x, y, z) => (ball(x, y, z) < 0 ? -1 : 1), wide, {}, /jumps from .*1 to .*1 at/],
    [(x, y, z) => (ball(x, y, z) < 0 ? -0.01 : 0.01), wide, {}, /jumps/],
    [(x, y, z) => 3 * ball(x, y, z), wide, {}, /changes by 3 over one unit.*give slope: 3$/],
    [(x, y, z) => x * x + y * y + z * z - 0.25, wide, {}, /give slope/],
    [(x, y, z) => 0.01 * ball(x, y, z), wide, {}, /only 0\.01 .*multiply it by 100/],
    [ball, wide, { slope: 50 }, /smaller slope/],
    [ball, [-0.3, -1, -1, 1, 1, 1], {}, /reaches past them at \[-0\.3, .*-0\.2.*clip: true/],
    [(x, y, z) => ball(x, y, z) + 1, wide, {}, /no surface .* 0\.5 away/],
    [(x, y, z) => ball(x, y, z) + calls++ * 1e-7, wide, {}, /two answers/],
    [ball, wide, { color: () => 'red' }, /color at \[/],
    [ball, wide, { slope: 0 }, /slope/],
    [ball, wide, { clip: 1 }, /clip/],
    [ball, wide, null, /options/],
    [ball, [1, 0, 0, 0, 1, 1], {}, /largest x/],
    [ball, [0, 0, 0], {}, /minX/],
    [ball, [-Infinity, 0, 0, 1, 1, 1], {}, /minX/],
    [undefined, wide, {}, /function/]
  ])
    assert.throws(
      () => sdfField(distance, bounds, options),
      error => error.code === 'WORLD3D_INPUT_INVALID' && says.test(error.message),
      String(says)
    );
  // The slope it names is one that passes.
  const wavy = (x, y, z) => ball(x, y, z) + 0.1 * Math.sin(10 * x);
  let named;
  assert.throws(
    () => sdfField(wavy, wide),
    error => (named = Number(/slope: ([\d.]+)$/.exec(error.message)[1])) > 0
  );
  assert.ok(closed(createSdfGeometry3D(sdfField(wavy, wide, { slope: named }), { resolution: 32 })));
  // Where none passes, since the formula runs away far from its surface, it says how to stop it, and that passes.
  const heart = (x, y, z) => {
    const a = x * x + 2.25 * z * z + y * y - 1;
    return a * a * a - x * x * y ** 3 - 0.1125 * z * z * y ** 3;
  };
  const room = [-1.5, -1.5, -1.5, 1.5, 1.5, 1.5];
  let least;
  assert.throws(
    () => sdfField(heart, room),
    error =>
      (least = Number(/too uneven .*Math\.max\(-([\d.]+), Math\.min\(\1, distance\)\)$/.exec(error.message)[1])) > 0
  );
  const stopped = (x, y, z) => Math.max(-least, Math.min(least, heart(x, y, z)));
  assert.throws(
    () => sdfField(stopped, room),
    error => (named = Number(/slope: ([\d.]+)$/.exec(error.message)[1])) > 0
  );
  const mesh = createSdfGeometry3D(sdfField(stopped, room, { slope: named }), { resolution: 32 });
  assert.ok(closed(mesh) && pieces(mesh) === 1);
  // What the trial grid did not meet is told of when it is met, not made into a hole.
  const late = sdfField((x, y, z) => (Math.hypot(x - 0.3125, y - 0.3125, z - 0.23) < 0.03 ? NaN : ball(x, y, z)), wide);
  assert.throws(
    () => createSdfGeometry3D(late),
    error => error.code === 'WORLD3D_INPUT_INVALID' && /NaN at \[0\.[23]\d+, 0\.[23]\d+, 0\.2/.test(error.message)
  );
});

// Break caught: an endless function refused or left open at its box, or a colour function ignored.
test('SF03 clip closes an endless function at its bounds, and a colour can follow the point', () => {
  const gyroid = (x, y, z) =>
    Math.sin(6 * x) * Math.cos(6 * y) + Math.sin(6 * y) * Math.cos(6 * z) + Math.sin(6 * z) * Math.cos(6 * x);
  const box = [-1, -1, -1, 1, 1, 1];
  const shape = sdfField(gyroid, box, { slope: 11, clip: true, color: (x, y) => (y > 0 ? 0xffffff : [0.1, 0.2, 0.3]) });
  assert.deepEqual([...shape.bounds], box);
  assert.ok(steepest(shape, 4000) <= 1.25);
  assert.ok(closed(createSdfGeometry3D(shape, { resolution: 40 })));
  assert.deepEqual(colorOf(shape, 0.2, 0.5, 0), [1, 1, 1]);
  colorOf(shape, 0.2, -0.5, 0).forEach((c, k) => assert.ok(close(c, [0.1, 0.2, 0.3][k], 1e-6)));
  // Asked about a point just past the box, as shading does, the colour function still sees one inside it.
  assert.deepEqual(colorOf(shape, 0, 1.01, 0), [1, 1, 1]);
});

const cat = r => sdfUnion([sdfSphere(0.5), sdfCapsule([0.3, 0, 0.3], [1.4, 0.2, 0.7], r)]);

// Break caught: a whisker missing from a model with nothing said; a warning for a part the mesh holds; a resolution
// named that still loses it.
test('SC01 a part thinner than the grid is found, with the resolution that holds it', () => {
  const lost = cat(0.008),
    report = checkSdfGeometry3D(lost, { resolution: 64 });
  assert.ok(pieces(createSdfGeometry3D(lost, { triangles: 0 })) > 1 || report.thin[0].length > 0.5);
  assert.equal(report.resolution, 64);
  const b = lost.bounds;
  assert.ok(close(report.cell, Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 64, 1e-9));
  assert.equal(report.thin.length, 1);
  const [part] = report.thin;
  assert.ok(close(part.thickness, 0.016, 0.001), 'as thick as it is: ' + part.thickness);
  assert.ok(part.length > 0.6 && part.length < 1.3, 'most of the whisker: ' + part.length);
  assert.ok(lost.distance(...part.at) < 0, 'a place inside it');
  assert.equal(report.enough, part.resolution);
  assert.ok(report.enough > 64 && report.enough <= 192);
  const finer = { resolution: report.enough, triangles: 0, occlusion: 0 };
  assert.deepEqual(checkSdfGeometry3D(lost, finer).thin, []);
  assert.equal(pieces(createSdfGeometry3D(lost, finer)), 1);
  const held = checkSdfGeometry3D(cat(0.03));
  assert.deepEqual([held.thin, held.enough, held.resolution], [[], 64, 64]);
  assert.ok(Object.isFrozen(report) && Object.isFrozen(report.thin) && Object.isFrozen(part));
});

// Break caught: the answer depending on how a rod happens to lie to the grid; beads taken for a rod.
test('SC02 rods at any angle are told apart: held in one piece, or reported', () => {
  const next = numbers(3);
  let reported = 0;
  for (let i = 0; i < 24; i++) {
    const u = next() * 2 - 1,
      a = next() * Math.PI * 2,
      q = Math.sqrt(1 - u * u),
      r = 0.004 + next() * 0.028;
    const shape = sdfUnion([sdfSphere(0.4), sdfCapsule([0, 0, 0], [q * Math.cos(a), u, q * Math.sin(a)], r)]);
    const report = checkSdfGeometry3D(shape, { resolution: 40 });
    if (report.thin.length > 0) reported++;
    else {
      const mesh = createSdfGeometry3D(shape, { resolution: 40, triangles: 0, occlusion: 0 }),
        p = mesh.getAttribute('position').data;
      // The mesh reaches the far end of the rod, less than the three cells not worth a word.
      let far = 0;
      for (let v = 0; v < p.length; v += 3)
        far = Math.max(far, p[v] * q * Math.cos(a) + p[v + 1] * u + p[v + 2] * q * Math.sin(a));
      assert.ok(far > 1 - report.cell * 3.5, 'reaches ' + far + ' at radius ' + r);
    }
  }
  assert.ok(reported >= 6 && reported <= 20, 'some of each: ' + reported);
});

// Break caught: a sheet, a bridge or a lone speck passed over; every edge, tip, seam or gap of a sound model reported.
test('SC03 sheets, bridges and specks count; edges, tips, seams and gaps do not', () => {
  const thin = shape => checkSdfGeometry3D(shape).thin;
  assert.equal(
    thin(sdfUnion([sdfBox([0.6, 0.6, 0.6]), sdfBox([2, 0.012, 1], { rotation: [0.1, 0, 0.2] })])).length,
    1,
    'a sheet'
  );
  assert.equal(
    thin(sdfBox([2, 0.01, 1], { at: [0, 0.013, 0] })).length,
    1,
    'a sheet by itself, which has no mesh at all'
  );
  // As thick as it is, wherever its two sides lie between the places it is measured at.
  for (const [thick, x, resolution] of [
    [0.0072, -0.7036, 40],
    [0.01, -0.705, 40],
    [0.01, -0.8, 40],
    [0.02, -0.8, 32]
  ]) {
    const sheet = sdfUnion([sdfSphere(0.5), sdfBox([thick, 0.5, 0.5], { at: [x, 0, 0] })]);
    const [part] = checkSdfGeometry3D(sheet, { resolution }).thin;
    assert.ok(close(part?.thickness, thick, thick * 0.1), thick + ' thick, said to be ' + part?.thickness);
  }
  const bridge = thin(
    sdfUnion([
      sdfSphere(0.4, { at: [-0.6, 0, 0] }),
      sdfSphere(0.4, { at: [0.6, 0, 0] }),
      sdfCapsule([-0.6, 0, 0], [0.6, 0, 0], 0.01)
    ])
  );
  assert.equal(bridge.length, 1, 'a bridge');
  assert.ok(Math.abs(bridge[0].at[0]) < 0.2);
  assert.equal(thin(sdfUnion([sdfSphere(1), sdfSphere(0.008, { at: [1.2, 0.3, 0.1] })])).length, 1, 'a speck');
  // A strand close to a body is not the body.
  assert.equal(thin(sdfUnion([sdfSphere(0.5), sdfTorus(0.53, 0.006)])).length, 1, 'a hoop round a ball');
  assert.ok(thin(sdfUnion([sdfSphere(1), sdfSphere(0.02, { at: [1, 0, 0] })])).length === 0, 'a bump');
  for (const [name, shape] of Object.entries({
    cone: sdfCone(0.5, 0, 2),
    lens: sdfIntersect([sdfSphere(1, { at: [0, 0.8, 0] }), sdfSphere(1, { at: [0, -0.8, 0] })]),
    seam: sdfUnion([sdfBox([1, 0.5, 1]), sdfBox([1, 0.5, 1], { at: [0, 0.5, 0] })]),
    gap: sdfSubtract(sdfBox([1, 1, 1]), sdfBox([0.01, 2, 2]))
  }))
    assert.deepEqual(thin(shape), [], name);
});

// Break caught: a head that falls off its thin neck with nothing said, since the neck by itself is short.
test('SC07 a short neck that holds two thick parts together is reported when the mesh breaks there', () => {
  const doll = neck =>
    sdfUnion([sdfSphere(0.4), sdfSphere(0.3, { at: [0, 0.8, 0] }), sdfCapsule([0, 0, 0], [0, 0.8, 0], neck)]);
  const lost = doll(0.012),
    report = checkSdfGeometry3D(lost);
  assert.ok(pieces(createSdfGeometry3D(lost, { triangles: 0, occlusion: 0 })) > 1);
  assert.equal(report.thin.length, 1);
  const [part] = report.thin;
  assert.ok(close(part.thickness, 0.024, 0.002), 'as thick as the neck: ' + part.thickness);
  assert.ok(part.at[1] > 0.39 && part.at[1] < 0.51, 'in the neck: ' + part.at);
  assert.ok(report.enough > 64 && report.enough <= 192);
  const finer = createSdfGeometry3D(lost, { resolution: report.enough, triangles: 0, occlusion: 0 });
  assert.equal(pieces(finer), 1);
  assert.deepEqual(checkSdfGeometry3D(finer).thin, []);
  assert.deepEqual(checkSdfGeometry3D(doll(0.03)).thin, []);
});

// Break caught: a foil thinner than the first step through it measured as 0, which no resolution holds, so that the
// report held an Infinity that a record or a message could not carry.
test('SC06 the report stays finite for a part as thin as paper', () => {
  const foil = sdfBox([1, 0.0002, 1], { at: [0, 0.013, 0] });
  for (const shape of [
    foil,
    sdfSweep(
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0]
      ],
      0.1,
      { aspect: 0.001 }
    )
  ]) {
    const report = checkSdfGeometry3D(shape, { resolution: 24 });
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
    assert.equal(report.thin.length, 1);
    const [{ thickness, resolution }] = report.thin;
    assert.ok(thickness > 0 && thickness <= report.cell / 40, 'thickness ' + thickness);
    assert.ok(resolution > 192 && report.enough === resolution, 'resolution ' + resolution);
  }
});

// Break caught: a finished mesh that cannot be asked about, or one from elsewhere taken for a distance field.
test('SC04 a finished mesh is looked at with what it was made from', () => {
  const lost = cat(0.008),
    options = { resolution: 48, sharp: true, triangles: 900 };
  const mesh = createSdfGeometry3D(lost, options);
  assert.deepEqual(checkSdfGeometry3D(mesh), checkSdfGeometry3D(lost, options));
  assert.equal(checkSdfGeometry3D(createSdfLod3D(lost).levels[0].object.geometry).thin.length, 1);
  assert.equal(checkSdfGeometry3D(createBoxGeometry3D()), undefined);
  assert.equal(checkSdfGeometry3D(new Geometry3D()), undefined);
  assert.equal(checkSdfGeometry3D(simplifyGeometry3D(mesh, { triangles: 300 }).geometry), undefined);
  assert.throws(() => checkSdfGeometry3D({}), INVALID);
  assert.throws(() => checkSdfGeometry3D(lost, null), INVALID);
  assert.throws(() => checkSdfGeometry3D(lost, { resolution: 7 }), INVALID);
  assert.throws(() => checkSdfGeometry3D(lost, { resolution: 193 }), { code: 'WORLD3D_BUDGET' });
});

// Break caught: the preview drawing a cat without its whiskers and saying nothing.
test('SC05 the model preview says which parts its picture lacks', () => {
  const [note, ...rest] = thinNotes('cat', checkSdfGeometry3D(cat(0.008)));
  assert.deepEqual(rest, []);
  assert.match(
    note,
    /^cat loses or breaks up a part 0\.016 thick and [\d.]+ long near \[.+\], thinner than its cells of 0\.03: give it resolution: \d+ or make it 0\.0\d+ thick$/
  );
  assert.match(thinNotes('cat', checkSdfGeometry3D(cat(0.002)))[0], /make it 0\.0\d+ thick, or a mesh of its own$/);
  assert.deepEqual(thinNotes('cat', checkSdfGeometry3D(cat(0.03))), []);
  const many = sdfUnion([0, 1, 2, 3, 4].map(i => sdfCapsule([i * 0.3, 0, 0], [i * 0.3, 1, 0], 0.005)));
  const notes = thinNotes('hair', checkSdfGeometry3D(many));
  assert.equal(notes.length, 4);
  assert.equal(notes[3], 'hair has 2 more parts as thin');
  // The page carries the same words and asks every mesh.
  const page = previewPage('/__model/m.mjs');
  assert.ok(page.includes(String(thinNotes)) && page.includes('W.checkSdfGeometry3D(o.geometry)'));
});
