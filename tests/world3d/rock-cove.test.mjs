// SPDX-License-Identifier: Apache-2.0
// The same living scene and the same camera survive every material toggle.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { createKit } from '../../examples/open-world/kit/kit.mjs';
import cove from '../../examples/open-world/rock-cove.mjs';

function anchors(meshes) {
  const keys = [];
  for (const mesh of meshes)
    for (let i = 0; i < mesh.count; i++) {
      const m = mesh.instanceMatrices;
      keys.push([m[i * 16 + 12], m[i * 16 + 14]].join(','));
    }
  return keys.sort();
}

for (const gl of [true, false])
  test(
    'rocky cove retains the same tide, cameras, trees and all 233 anchors on ' + (gl ? 'WebGL2' : 'WebGPU'),
    async t => {
      const rec = gl ? recordingGL() : recordingGPU(t);
      const options = { canvas: rec.canvas, antialias: false, shadowAtlasSize: 1024 };
      const renderer = gl
        ? createWebGL2Renderer3D(options)
        : await createWebGPURenderer3D({ ...options, device: rec.device });
      try {
        const scene = new W.Scene3D(),
          camera = W.createPerspectiveCamera3D({ aspect: 1.6, fov: 50, near: 0.1, far: 2000 });
        const state = Object.fromEntries(cove.toggles.map(toggle => [toggle.key, toggle.on]));
        const toggles = [],
          frames = [];
        const lab = {
          scene,
          camera,
          renderer,
          world3d: W,
          isOn: key => state[key],
          look: (p, target) => camera.setPosition(...p).lookAt(...target),
          seeded: seed => () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296,
          onFrame: fn => frames.push(fn),
          onToggle: fn => toggles.push(fn)
        };
        lab.kit = createKit(lab);
        const { trees, old, rocks, sea } = cove.setup(lab);
        assert.ok(trees.count > 50);
        const points = anchors(old);
        assert.equal(points.length, 233);
        assert.deepEqual(anchors(rocks.children), points);
        const treeSlots = trees.masses.map(mass => mass.count);
        const previous = Array.from(camera.position);
        const totals = [];
        for (const visible of [false, true, false, true]) {
          for (const set of toggles) set('rocks', visible);
          for (const frame of frames) frame(0, 2);
          renderer.render(scene, camera);
          assert.equal(sea.time, 2);
          assert.equal(rocks.visible, visible);
          assert.ok(old.every(mesh => mesh.visible !== visible));
          assert.deepEqual(Array.from(camera.position), previous);
          assert.deepEqual(
            trees.masses.map(mass => mass.count),
            treeSlots
          );
          totals.push([renderer.info.drawCalls, renderer.info.triangles]);
        }
        assert.deepEqual(totals.slice(0, 2), totals.slice(2));
        assert.ok(totals[1][0] > 0 && totals[1][0] <= totals[0][0] + 10);
        assert.notDeepEqual(totals[0], totals[1]);
      } finally {
        renderer.dispose();
      }
    }
  );

test('roughness return must opt in and have a normal hook', () => {
  for (const normalRoughness of [true, 1, 'yes']) {
    assert.throws(
      () => W.createCustomShader3D({ key: 'bad', glsl: 'fragment', normalRoughness }),
      error => error.code === 'WORLD3D_INPUT_INVALID'
    );
  }
  assert.equal(W.createCustomShader3D({ key: 'old', wgslNormal: 'normal' }).normalRoughness, undefined);
});
