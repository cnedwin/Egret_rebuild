// SPDX-License-Identifier: Apache-2.0
// Hold the geometry and clock fixed while changing the seabed and foam switches.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { createKit } from '../../examples/open-world/kit/kit.mjs';
import { bedY } from '../../examples/open-world/kit/tidal-shore.mjs';
import beach from '../../examples/open-world/tidal-surf.mjs';

for (const gl of [true, false])
  test(
    'the cove keeps the same water when comparing transmission and surf on ' + (gl ? 'WebGL2' : 'WebGPU'),
    async t => {
      const rec = gl ? recordingGL() : recordingGPU(t);
      const options = { canvas: rec.canvas, antialias: false };
      const renderer = gl
        ? createWebGL2Renderer3D(options)
        : await createWebGPURenderer3D({ ...options, device: rec.device });
      try {
        const scene = new W.Scene3D(),
          camera = W.createPerspectiveCamera3D({ aspect: 1.6, fov: 50, near: 0.1, far: 2000 });
        const state = Object.fromEntries(beach.toggles.map(toggle => [toggle.key, toggle.on]));
        const lab = {
          scene,
          camera,
          renderer,
          world3d: W,
          isOn: key => state[key],
          look: (p, target) => camera.setPosition(...p).lookAt(...target),
          seeded: seed => () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296,
          onFrame: fn => {
            lab.step = fn;
          },
          onToggle: fn => {
            lab.select = fn;
          }
        };
        lab.kit = createKit(lab);
        beach.setup(lab);
        lab.step(0, 2);
        const sea = scene.children.find(node => node instanceof W.Water3D);
        const u = sea.material.shader.uniforms;
        const height = sea.heightAt(0.25, 1.75);
        assert.equal(u[0], 2);
        assert.ok(bedY(0, 1) < height && bedY(0, 9) > 0);
        const draws = [];
        for (const [clear, breakers] of [
          [false, false],
          [true, false],
          [true, true]
        ]) {
          lab.select('clear', clear);
          lab.select('breakers', breakers);
          assert.deepEqual([...u.slice(12, 14)], [+clear, +breakers]);
          renderer.render(scene, camera);
          draws.push(renderer.info.drawCalls);
          assert.equal(sea.heightAt(0.25, 1.75), height);
        }
        assert.ok(draws[0] > 0);
        assert.equal(new Set(draws).size, 1);
        lab.step(1 / 60, 2 + 1 / 60);
        assert.notEqual(u[0], 2);
        assert.notEqual(sea.heightAt(0.25, 1.75), height);
      } finally {
        renderer.dispose();
      }
    }
  );
