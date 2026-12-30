// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWater3D, createWaterMaterial3D, isBuiltinWaterMaterial3D } from '@egret/engine/world3d';

const flat = { reflectionSize: 0, steepness: 0 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.000002, `${a} versus ${b}`);

test('water uses independent grid axes and keeps the original grid and shader by default', () => {
  const a = createWater3D({ ...flat, segments: 3 });
  const b = createWater3D({ ...flat, segmentsX: 3, segmentsZ: 3, filterWaves: false });
  for (const key of ['position', 'normal', 'uv']) {
    assert.deepEqual(a.geometry.getAttribute(key).data, b.geometry.getAttribute(key).data);
  }
  assert.deepEqual(a.geometry.index.data, b.geometry.index.data);
  assert.equal(a.material.shader.key, 'world3d-water');
  assert.ok(isBuiltinWaterMaterial3D(a.material));
  assert.deepEqual(a.material.shader.uniforms, b.material.shader.uniforms);
  const water = createWater3D({ ...flat, width: 40, depth: 512, segments: 2, segmentsZ: 4 });
  assert.equal(water.geometry.getAttribute('position').count, 15);
  assert.deepEqual([...water.geometry.getAttribute('position').data.slice(-3)], [20, 0, 256]);
  assert.deepEqual([...water.geometry.index.data.slice(0, 6)], [0, 3, 1, 1, 3, 4]);
  assert.equal(water.geometry.index.count, 48);
  assert.equal(water.geometry.index.data.at(-1), 14);
  assert.ok(water.geometry.index.data instanceof Uint16Array);
  const deep = createWater3D({ ...flat, segmentsX: 127, segmentsZ: 511 });
  assert.ok(deep.geometry.index.data instanceof Uint32Array);
  assert.equal(deep.geometry.index.data.at(-1), 65535);
  for (const key of ['segments', 'segmentsX', 'segmentsZ']) {
    for (const v of [0, 1.5, -1, NaN, Infinity, 1025]) {
      assert.throws(() => createWater3D({ ...flat, [key]: v }), {
        code: v === 1025 ? 'WORLD3D_BUDGET' : 'WORLD3D_INPUT_INVALID'
      });
    }
  }
});

test('a long river rejects aliases on the long axis while retaining the detail normal', () => {
  const river = createWater3D({
    width: 40,
    depth: 512,
    segments: 96,
    wavelength: 2.8,
    filterWaves: true,
    reflectionSize: 0
  });
  river.setPosition(0, -1.65, 0);
  river.updateWorldMatrix();
  for (let t = 0; t < 6; t++) {
    river.update(0.17);
    close(river.heightAt(1, -20), -1.65);
    close(river.waveHeightAt(1, -20), 0);
  }
  const filtered = river.material.shader;
  close(filtered.uniforms[10], 40 / 96);
  close(filtered.uniforms[11], 512 / 96);
  assert.equal(filtered.glslNormal, createWaterMaterial3D().shader.glslNormal);
  assert.ok(filtered.wgslNormal.includes('slope'));
  assert.notEqual(filtered.key, 'world3d-water');
  assert.equal(isBuiltinWaterMaterial3D(river.material), false);
});

test('filtered heights follow the two mesh triangles and a translated still-water reference', () => {
  const make = y => {
    const w = createWater3D({
      ...flat,
      width: 8,
      depth: 8,
      segmentsX: 16,
      segmentsZ: 8,
      direction: [1, 0],
      wavelength: 3,
      amplitude: 0.135
    });
    w.setPosition(0, y, 0);
    w.updateWorldMatrix();
    w.time = 1.8;
    return w;
  };
  const a = make(0);
  const b = make(-1.65);
  // Independent vertex reference. Bands at two samples or fewer contribute no displacement.
  function y(x, z) {
    return [0, 0.63, -0.94, 1.71].reduce((h, angle, i) => {
      const length = 3 * [1, 0.62, 0.37, 0.23][i];
      const k = (2 * Math.PI) / length;
      const step = Math.max(0.5 * Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
      const t = Math.max(0, Math.min(1, (4 * step) / length - 1));
      const phase = k * (x * Math.cos(angle) + z * Math.sin(angle)) - Math.sqrt(9.81 * k) * a.time;
      return h + 0.135 * [1, 0.55, 0.3, 0.16][i] * (1 - t * t * (3 - 2 * t)) * Math.sin(phase);
    }, 0);
  }
  close(a.heightAt(0.1, 0.3), 0.5 * y(0, 0) + 0.2 * y(0.5, 0) + 0.3 * y(0, 1));
  close(a.heightAt(0.4, 0.7), 0.5 * y(0.5, 1) + 0.3 * y(0.5, 0) + 0.2 * y(0, 1));
  for (let x = -3; x <= 3; x += 0.25) {
    close(a.waveHeightAt(x, 0.25), b.waveHeightAt(x, 0.25));
    close(b.heightAt(x, 0.25), b.waveHeightAt(x, 0.25) - 1.65);
  }
});

test('the horizontal pull of a resolved wave is included when finding the surface', () => {
  const water = createWater3D({
    ...flat,
    width: 8,
    depth: 8,
    segmentsX: 16,
    segmentsZ: 4,
    direction: [1, 0],
    wavelength: 2.5,
    steepness: 0.5,
    amplitude: 0.1
  });
  water.time = 0;
  // Z spacing suppresses the three oblique waves. Sample the displaced vertex at x = 0.5.
  const phase = (2 * Math.PI * 0.5) / 2.5;
  close(water.heightAt(0.5 - 0.05 * Math.cos(phase), 0), 0.1 * Math.sin(phase));
});

test('a projected edge triangle remains reachable after an intermediate estimate leaves the grid', () => {
  const w = createWater3D({
    width: 8,
    depth: 5,
    segmentsX: 16,
    segmentsZ: 8,
    wavelength: 3,
    amplitude: 0.25,
    steepness: 1,
    direction: [1, 0.37],
    reflectionSize: 0
  });
  w.time = 1.32;
  // Centroid of displaced vertices 32, 49 and 33, the unique triangle under this point.
  close(w.heightAt(3.415282689249856, -1.8019137683361197), 0.074375789);
  w.dispose();

  // Another unique hit whose unrestricted plane intersections oscillate between distant cells.
  const interior = createWater3D({
    width: 8,
    depth: 5,
    segmentsX: 16,
    segmentsZ: 8,
    wavelength: 3,
    amplitude: 0.26,
    steepness: 1,
    direction: [1, 0.37],
    reflectionSize: 0
  });
  interior.time = 7.48;
  close(interior.heightAt(-1.613614629567171, -1.8375877881567797), -0.008050293);
  interior.dispose();
});

test('very dense X cells can move across the sampling point without a fold', () => {
  const w = createWater3D({
    width: 8,
    depth: 4,
    segmentsX: 512,
    segmentsZ: 8,
    wavelength: 8,
    amplitude: 0.2,
    steepness: 0.6,
    direction: [1, 0.37],
    reflectionSize: 0
  });
  w.time = 0.11;
  close(w.heightAt(0.19610294069297726, -0.23957394611343572), -0.052143209);
  w.dispose();
});

test('optional fine wind does not put otherwise identical filtered grids on different clocks', () => {
  const grid = { ...flat, segmentsX: 16, segmentsZ: 16, width: 12, depth: 12 };
  const a = createWater3D(grid),
    b = createWater3D({ ...grid, windDirection: [1, 0] });
  a.time = b.time = 86400;
  for (let step = 0; step < 240; step++) {
    a.update(1 / 240);
    b.update(1 / 240);
  }
  assert.equal(a.time, b.time);
  assert.equal(a.heightAt(0, 0), b.heightAt(0, 0));
  a.dispose();
  b.dispose();
});

test('steep but non-folded waves on coarse grids use adjacent faces, not a distant extrapolation', () => {
  const w = createWater3D({
    width: 8,
    depth: 5,
    segmentsX: 16,
    segmentsZ: 8,
    wavelength: 3,
    amplitude: 0.28,
    steepness: 1,
    direction: [1, 0.37],
    reflectionSize: 0
  });
  w.time = 8.14;
  close(w.heightAt(2.1265074408794646, -1.284952558588614), -0.009830784);
  w.dispose();
});
