// SPDX-License-Identifier: Apache-2.0
// The MotionForge skinning surface treats a lost context like a notified loss, before the event arrives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBonesSurface } from '../../tools/motionforge/lib/skin-gl.mjs';

function lostWindowSurface() {
  const state = { lost: false, refuseBuffers: false };
  const listeners = new Map();
  const overrides = {
    getParameter: () => 4096,
    createShader: () => ({}),
    createProgram: () => (state.lost ? null : {}),
    createBuffer: () => (state.lost || state.refuseBuffers ? null : {}),
    createTexture: () => (state.lost ? null : {}),
    getProgramParameter: () => true,
    getUniformLocation: () => ({}),
    getError: () => 0,
    isContextLost: () => state.lost,
    NO_ERROR: 0
  };
  const gl = new Proxy(overrides, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && /^[A-Z0-9_]+$/.test(prop)) return 1;
      return () => undefined;
    }
  });
  const canvas = {
    width: 64,
    height: 64,
    getContext: () => gl,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: type => listeners.delete(type)
  };
  const surface = createBonesSurface(canvas, [{ width: 4, height: 4 }], [{ filter: ['Linear', 'Linear'], pma: false }]);
  return { surface, state, listeners };
}
const binding = () => ({
  bytes: 160,
  buffers: () => ({ influences: new Float32Array(16), uvs: new Float32Array(8), triangles: new Uint16Array(6) })
});
const pose = b => ({
  bones: [{ a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 }],
  draws: [
    {
      binding: b,
      positions: new Float32Array(8),
      uvs: new Float32Array(8),
      triangles: new Uint16Array(6),
      color: [1, 1, 1, 1],
      page: 0
    }
  ]
});

test('a draw after the context is lost and before the event reports false instead of throwing', () => {
  const { surface, state, listeners } = lostWindowSurface();
  assert.equal(surface.draw(pose(binding()), 1, 1, 0, 0), true);
  state.lost = true;
  assert.equal(surface.draw(pose(binding()), 1, 1, 0, 0), false);
  listeners.get('webglcontextlost')({ preventDefault() {} });
  assert.equal(surface.draw(pose(binding()), 1, 1, 0, 0), false);
  assert.equal(surface.stats().lost, true);
});

test('a mesh that cannot be allocated falls back to the streamed upload', () => {
  const { surface, state } = lostWindowSurface();
  state.refuseBuffers = true;
  assert.equal(surface.draw(pose(binding()), 1, 1, 0, 0), true);
  assert.equal(surface.stats().gpuDraws, 0);
  assert.equal(surface.stats().cpuDraws, 1);
});
