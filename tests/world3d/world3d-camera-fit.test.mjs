// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createOrthographicCamera3D, createPerspectiveCamera3D, fitCamera3D } from '@egret/engine/world3d';
import sample, { workbenchShot } from '../../examples/open-world/camera-fit.mjs';
import { createKit } from '../../examples/open-world/kit/kit.mjs';

const straight = {
  direction: [0, 0, -1],
  visible: [-1, -1, 1, 1],
  bounds: [-1, -1, 0, 1, 1, 0]
};

function close(a, b, epsilon = 1e-5) {
  assert.ok(Math.abs(a - b) <= epsilon, a + ' vs ' + b);
}

function project(camera, shot, up) {
  camera.setPosition(...shot.position).lookAt(...shot.target, up);
  camera.updateViewMatrices();
  return point => camera.worldToScreenPoint([], point);
}

function corners([x0, y0, z0, x1, y1, z1]) {
  const points = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) points.push([x, y, z]);
  return points;
}

function verify(camera, options, more = []) {
  const shot = fitCamera3D(camera, options);
  assert.equal(shot.fits, true, JSON.stringify(shot));
  assert.deepEqual(shot.clipped, []);
  assert.deepEqual(shot.reasons, []);
  const screen = project(camera, shot, options.up);
  const [l, b, r, t] = options.visible;
  const inset = (options.padding ?? 0) - 1e-5;
  for (const p of [...corners(options.bounds), ...(options.points ?? []), ...more]) {
    const [x, y, z] = screen(p);
    assert.ok(
      x >= l + inset && x <= r - inset && y >= b + inset && y <= t - inset && Math.abs(z) <= 1.00001,
      JSON.stringify({ p, x, y, z, visible: options.visible })
    );
  }
  const length = Math.hypot(...options.direction);
  for (let i = 0; i < 3; i++) close((shot.target[i] - shot.position[i]) / shot.distance, options.direction[i] / length);
  return shot;
}

// World origin [24, 2, 24]. Independent landmarks on the crossbeam, pegs, stand, open lid and rim.
// These include points the example does not explicitly name to the solver.
const beam = [
  [21.283, 3.59, 26.368],
  [22.495, 3.59, 26.368],
  [21.308, 4.026, 26.368],
  [21.458, 2.532, 26.207],
  [22.32, 2.532, 26.207]
];
const coffer = [
  ...corners([22.574, 2.291, 26.1825, 23.202, 2.339, 26.6055]),
  ...corners([22.713, 2, 26.214, 23.063, 2.078, 26.574]),
  [22.5975, 2.742, 26.234],
  [23.1785, 2.742, 26.234],
  [22.603, 2.553, 26.547],
  [23.173, 2.553, 26.547]
];

for (const aspect of [1.6, 16 / 9, 2.44])
  for (const left of [false, true]) {
    test('workbench and open case at ' + aspect + ', panel on ' + (left ? 'left' : 'right'), () => {
      const camera = createPerspectiveCamera3D({ fov: 44, near: 0.09, far: 950, aspect });
      const only = workbenchShot(left, false, false);
      verify(camera, only, beam);
      assert.ok(
        coffer.some(p => camera.worldToScreenPoint([], p)[0] > only.visible[2]),
        'checking the beam alone missed the case beyond the right edge'
      );
      const both = workbenchShot(left, true, false);
      verify(camera, both, [...beam, ...coffer]);
      const limited = fitCamera3D(camera, workbenchShot(left, true, true));
      assert.equal(limited.fits, false);
      assert.deepEqual(limited.reasons, ['maxDistance']);
      assert.equal(limited.distance, 1.65);
      assert.ok(limited.clipped.some(p => p.kind === 'point'));
    });
  }

test('the lab switch frames every vertex on both sides without a renderer', () => {
  const scene = new W.Scene3D(),
    camera = createPerspectiveCamera3D();
  scene.addChild(camera);
  const state = { case: true, left: false, limit: false };
  let reframe;
  const lab = {
    world3d: W,
    scene,
    camera,
    seeded: seed => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296,
    need: key => ({ [key]: W[key] }),
    isOn: key => state[key],
    onToggle: fn => {
      reframe = fn;
    },
    look: (position, target) => camera.setPosition(...position).lookAt(...target),
    note() {}
  };
  lab.kit = createKit(lab);
  try {
    sample.setup(lab);
    const vertices = [];
    for (const part of scene.children) {
      if (!(part instanceof W.Mesh3D) || part.name === 'ground') continue;
      part.updateWorldMatrix();
      const positions = part.geometry.getAttribute('position').data;
      for (let i = 0; i < positions.length; i += 3)
        vertices.push(W.vec3TransformMat4([], positions.subarray(i, i + 3), part.matrixWorld));
    }
    assert.ok(vertices.length > 0);
    for (const aspect of [1.6, 16 / 9, 2.44])
      for (const left of [false, true]) {
        camera.aspect = aspect;
        state.left = left;
        reframe();
        camera.updateViewMatrices();
        const [l, b, r, t] = workbenchShot(left, true, false).visible;
        for (const vertex of vertices) {
          const [x, y, z] = camera.worldToScreenPoint([], vertex);
          assert.ok(x > l && x < r && y > b && y < t && Math.abs(z) < 1, String(vertex));
        }
      }
  } finally {
    W.disposeSubtree3D(scene);
  }
});

test('a tight one-sided fit uses the available width and leaves the current camera untouched', () => {
  const camera = createPerspectiveCamera3D({ fov: 90, aspect: 1, near: 0.1, far: 2 });
  camera.setPosition(7, 8, 9).lookAt(1, 2, 3);
  camera.updateViewMatrices();
  const position = camera.position.slice(),
    orientation = camera.quaternion.slice(),
    view = camera.viewProjectionMatrix.slice();
  const options = { ...straight, visible: [-1, -1, 0, 1], maxDistance: 2 };
  const shot = fitCamera3D(camera, options);
  assert.equal(shot.fits, true);
  close(shot.distance, 2);
  close(shot.target[0], 1);
  assert.deepEqual(camera.position, position);
  assert.deepEqual(camera.quaternion, orientation);
  assert.deepEqual(camera.viewProjectionMatrix, view);
  verify(camera, options);
  assert.equal(fitCamera3D(camera, { ...options, maxDistance: 1.99 }).fits, false);
});

test('oblique view with roll, displaced rectangle, zoom, padding, extra depth and typed input', () => {
  const camera = createPerspectiveCamera3D({ fov: 58, aspect: 1.3 });
  camera.zoom = 1.75;
  const options = {
    direction: [2, -3, 1],
    up: [-1, 3, 2],
    visible: [0.1, -0.83, 0.9, -0.12],
    padding: 0.02,
    bounds: new Float32Array([17, 4, -11, 19, 6, -10]),
    points: [new Float64Array([22, 3, -8]), [18, 8, -12]]
  };
  const shot = verify(camera, options);
  const farther = verify(camera, { ...options, minDistance: shot.distance * 2 });
  close(farther.distance, shot.distance * 2);
  const closer = fitCamera3D(camera, { ...options, maxDistance: shot.distance * 0.99 });
  assert.equal(closer.fits, false);
  assert.ok(closer.clipped.some(p => p.edges.includes('bottom') || p.edges.includes('left')));
});

test('an extra landmark behind the camera keeps its input index and the near limit', () => {
  const camera = createPerspectiveCamera3D({ fov: 90, near: 0.5, far: 20 });
  const shot = fitCamera3D(camera, {
    ...straight,
    points: [
      [0, 0, 0],
      [0, 0, 4]
    ],
    maxDistance: 2
  });
  assert.deepEqual(shot.reasons, ['maxDistance']);
  assert.deepEqual(shot.clipped, [{ kind: 'point', index: 1, edges: ['near', 'behind'] }]);
  const deep = fitCamera3D(camera, { ...straight, points: [[0, 0, -21]] });
  assert.deepEqual(deep.reasons, ['far']);
  assert.deepEqual(deep.clipped, [{ kind: 'point', index: 0, edges: ['far'] }]);
});

test('a point and a straight overhead direction still give a usable eye position', () => {
  const camera = createPerspectiveCamera3D({ near: 0.2 });
  const options = { ...straight, bounds: [0, 0, 0, 0, 0, 0], direction: [0, -2, 0] };
  const shot = verify(camera, options);
  assert.ok(shot.distance >= 0.2);
  close(shot.position[1], 0.2);
});

test('a narrow orthographic view cannot be repaired by backing away', () => {
  const camera = createOrthographicCamera3D({ height: 4, aspect: 1, near: -4, far: 30 });
  camera.zoom = 2;
  const options = { ...straight, visible: [-0.9, -0.2, 0.4, 0.7], minDistance: 20 };
  const shot = fitCamera3D(camera, options);
  assert.deepEqual(shot.reasons, ['width', 'height']);
  assert.equal(shot.fits, false);
  assert.equal(shot.clipped.length, 8);
  assert.deepEqual(shot.clipped[0], { kind: 'corner', index: 0, edges: ['left', 'bottom'] });
  assert.deepEqual(shot.clipped[7], { kind: 'corner', index: 7, edges: ['right', 'top'] });
  camera.zoom = 0.8;
  verify(camera, options);
});

test('padding can consume the whole rectangle; malformed input and custom projections are refused', () => {
  const camera = createPerspectiveCamera3D();
  const collapsed = fitCamera3D(camera, { ...straight, visible: [-0.25, -0.5, 0.25, 0.5], padding: 0.25 });
  assert.equal(collapsed.fits, false);
  assert.deepEqual(collapsed.reasons, ['empty']);
  assert.equal(collapsed.clipped.length, 8);
  for (const change of [
    { visible: [-2, 0, 1, 1] },
    { visible: [0, 1, -1, 1] },
    { bounds: [1, 1, 1, 0, 0, 0] },
    { bounds: [] },
    { direction: [0, 0, 0] },
    { up: [0, 0, 0] },
    { points: [[1, NaN, 0]] },
    { padding: -0.1 },
    { minDistance: 4, maxDistance: 2 },
    { maxDistance: Infinity }
  ]) {
    assert.throws(() => fitCamera3D(camera, { ...straight, ...change }), { code: 'WORLD3D_INPUT_INVALID' });
  }
  camera.customProjection = camera.projectionMatrix.slice();
  assert.throws(() => fitCamera3D(camera, straight), { code: 'WORLD3D_INPUT_INVALID' });
});
