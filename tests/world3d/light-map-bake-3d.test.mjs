// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  InstancedMesh3D,
  Mesh3D,
  Object3D,
  World3DError,
  bakeLightMap3D,
  createBoxGeometry3D,
  createGeometry3D,
  createLightMapGeometry3D,
  createPlaneGeometry3D,
  createRockGeometry3D,
  createRockMaterial3D,
  createStandardMaterial3D,
  isHalfFloatPixels3D
} from '@egret/engine/world3d';

const one = 0x3c00;
const direct = { direction: [0, 0, 1], color: [1, 2, 3] };
const settings = { channel: 0, size: 8, padding: 0, rays: 32 };
const plane = (size = 1, color = 0xffffff) =>
  new Mesh3D(createPlaneGeometry3D({ width: size, height: size }), createStandardMaterial3D({ color }));
const pixels = result => result.texture.source.data;
const row = (result, x, y) => {
  const i = 4 * (x + y * result.texture.source.width);
  return Array.from(pixels(result).subarray(i, i + 4));
};

test('an open sky in linear half floats preserves highlights and leaves the direct sun and material alone', () => {
  const mesh = plane(1, 0xff0000);
  assert.throws(() => bakeLightMap3D(mesh, mesh, { size: 4 }), /uv1/);
  const bake = bakeLightMap3D(mesh, mesh, { ...settings, sun: direct, sky: [2, 1, 0.5] });
  assert.equal(mesh.material.lightMap, undefined);
  assert.equal(bake.triangleCount, 2);
  assert.equal(bake.coveredTexels, 64);
  assert.equal(bake.paddedTexels, 0);
  assert.equal(bake.rayCount, 64 * 32);
  assert.ok(isHalfFloatPixels3D(bake.texture.source));
  assert.equal(bake.texture.colorSpace, 'linear');
  assert.equal(bake.texture.channel, 0);
  assert.equal(bake.texture.mipmaps, false);
  assert.equal(bake.texture.flipY, false);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) assert.deepEqual(row(bake, x, y), [0x4000, one, 0x3800, one]);
  mesh.material.lightMap = bake.texture;
  mesh.material.touch();
  mesh.material.lightMap = undefined;
  mesh.material.touch();
  bake.texture.dispose();
  assert.ok(bake.texture.isDisposed);
  assert.ok(!mesh.geometry.isDisposed && !mesh.material.isDisposed);
});

test('baked receivers and occluders follow the same indexed material groups as drawing', () => {
  const options = { ...settings, rays: 1 };
  const geometry = createPlaneGeometry3D();
  const front = createStandardMaterial3D(),
    back = createStandardMaterial3D({ side: 'back' });
  const grouped = new Mesh3D(geometry, [front, back]),
    single = new Mesh3D(geometry, front);
  function check(mesh, texels, triangles) {
    const bake = bakeLightMap3D(mesh, mesh, options);
    assert.equal(bake.coveredTexels, texels);
    assert.equal(bake.rayCount, texels);
    assert.equal(bake.triangleCount, triangles);
    bake.texture.dispose();
  }
  // A single material draws the whole index buffer, irrespective of the stored groups.
  geometry.clearGroups().addGroup(0, 0, 1);
  assert.throws(() => bakeLightMap3D(grouped, grouped, options), /no receiver triangles/);
  check(single, 64, 2);
  geometry.addGroup(3, 3, 0);
  check(grouped, 36, 1);
  check(single, 64, 2);
  geometry.addGroup(0, 3, 0);
  check(grouped, 64, 2);
  geometry.clearGroups().addGroup(0, 3, 0).addGroup(3, 3, 1);
  assert.throws(() => bakeLightMap3D(grouped, grouped, options), /mixed receiver sides/);
  back.visible = false;
  check(grouped, 36, 1);
  geometry.clearGroups();
  check(grouped, 64, 2);
  for (const [start, count] of [
    [-3, 3],
    [0, 4],
    [3, 6],
    [1, 3]
  ]) {
    geometry.clearGroups().addGroup(start, count);
    assert.throws(() => bakeLightMap3D(grouped, grouped, options), /material group/);
  }
  geometry.dispose();
  front.dispose();
  back.dispose();
});

test('a hidden non-indexed triangle cannot invalidate the visible receiver UV layout', () => {
  const tri = [0, 0, 0, 1, 0, 0, 0, 1, 0],
    uv = [0, 0, 1, 0, 0, 1];
  const geometry = createGeometry3D({ positions: [...tri, ...tri], uvs: [...uv, ...uv] });
  const material = createStandardMaterial3D();
  const mesh = new Mesh3D(geometry.addGroup(3, 3), [material]);
  const bake = bakeLightMap3D(mesh, mesh, settings);
  assert.equal(bake.coveredTexels, 36);
  assert.equal(bake.triangleCount, 1);
  bake.texture.dispose();
  geometry.addGroup(0, 3);
  assert.throws(() => bakeLightMap3D(mesh, mesh, settings), /overlapping/);
  geometry.dispose();
  material.dispose();
});

test('UV1 shares diagonal edges, accepts reversed islands and pads one ring without flipping rows', () => {
  const mesh = plane();
  mesh.geometry.setAttribute(
    'uv1',
    new Attribute3D(Float32Array.from([0.75, 0.5, 0.25, 0.5, 0.75, 0.125, 0.25, 0.125]), 2)
  );
  const bake = bakeLightMap3D(mesh, mesh, { size: 8, padding: 1, rays: 1 });
  assert.equal(bake.texture.channel, 1);
  assert.equal(bake.texture.wrapS, 'clamp');
  assert.equal(bake.texture.wrapT, 'clamp');
  assert.equal(bake.coveredTexels, 12);
  assert.equal(bake.paddedTexels, 18);
  assert.deepEqual(row(bake, 1, 0), [one, one, one, one]);
  assert.deepEqual(row(bake, 6, 4), [one, one, one, one]);
  assert.deepEqual(row(bake, 6, 5), [0, 0, 0, 0]);
  assert.deepEqual(row(bake, 0, 3), [0, 0, 0, 0]);
  bake.texture.dispose();
});

test('sky occlusion and one coloured bounce use the same static scene at a fixed seed', () => {
  const root = new Object3D();
  const mesh = root.addChild(plane().setScale(-1, 0.8, 1));
  const wall = root.addChild(plane(200, 0xff0000).setPosition(0, 0, 1).setRotation(0, Math.PI, 0));
  root.setPosition(15, 1, -6).setRotation(0, Math.PI / 3, 0);
  const dark = bakeLightMap3D(mesh, root, { ...settings, bounces: 0 });
  assert.ok(pixels(dark).every((v, i) => v === (i % 4 === 3 ? one : 0)));
  const options = { ...settings, seed: 771 };
  const bounce = bakeLightMap3D(mesh, root, options);
  const again = bakeLightMap3D(mesh, root, options);
  assert.deepEqual(pixels(bounce), pixels(again));
  assert.notEqual(pixels(bounce).buffer, pixels(again).buffer);
  assert.equal(bounce.rayCount, 2 * 64 * 32);
  const alternate = bakeLightMap3D(mesh, root, { ...options, seed: 772 });
  assert.notDeepEqual(pixels(alternate), pixels(bounce));
  alternate.texture.dispose();
  assert.ok(pixels(bounce).every((v, i) => (i % 4 === 0 ? v > 0 && v < one : v === (i % 4 === 3 ? one : 0))));
  const blue = bakeLightMap3D(mesh, root, {
    ...options,
    albedo: material => (material === wall.material ? [0, 0, 0.6] : undefined)
  });
  assert.equal(row(blue, 3, 3)[0], 0);
  assert.ok(row(blue, 3, 3)[2] > 0);
  const clear = bakeLightMap3D(mesh, root, { ...options, filter: node => node !== wall });
  assert.equal(clear.triangleCount, 2);
  assert.deepEqual(row(clear, 4, 2), [one, one, one, one]);
  for (const result of [dark, bounce, again, blue, clear]) result.texture.dispose();
});

test('a sun contributes through a lit wall, never directly on the receiving plane', () => {
  const root = new Object3D();
  const mesh = root.addChild(plane());
  const dark = bakeLightMap3D(mesh, root, { ...settings, sky: [0, 0, 0], sun: direct });
  assert.deepEqual(row(dark, 3, 4), [0, 0, 0, one]);
  root.addChild(plane(100, 0x00ff00).setPosition(0, 0, 2).setRotation(0, Math.PI, 0));
  const reflected = bakeLightMap3D(mesh, root, {
    ...settings,
    sky: [0, 0, 0],
    sun: { direction: [0, 0, -2], color: [3, 3, 3] }
  });
  const [red, green, blue] = row(reflected, 3, 4);
  assert.equal(red + blue, 0);
  assert.ok(green > one);
  // With a black sky, trace one primary and one sun test per texel sample.
  assert.equal(reflected.rayCount, 64 * 32 * 2);
  reflected.texture.dispose();
  dark.texture.dispose();
});

test('automatic box charts bake without attaching to or changing the source geometry', () => {
  const original = createBoxGeometry3D();
  const geometry = createLightMapGeometry3D(original, { size: 32, padding: 1 });
  const mesh = new Mesh3D(geometry, createStandardMaterial3D());
  const result = bakeLightMap3D(mesh, mesh, { size: 32, padding: 1, rays: 4 });
  assert.equal(result.triangleCount, 12);
  assert.ok(result.coveredTexels > 0 && result.paddedTexels > 0);
  assert.equal(original.getAttribute('uv1'), undefined);
  assert.ok(pixels(result).every((v, i, data) => v === data[(i & ~3) + 3]));
  result.texture.dispose();
});

test('reject even subpixel overlaps, empty layouts, invalid coordinates and degenerate faces', () => {
  const triangle = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  function bake(uvs, positions = triangle) {
    const mesh = new Mesh3D(createGeometry3D({ positions, uvs }), createStandardMaterial3D());
    return bakeLightMap3D(mesh, mesh, settings);
  }
  const first = [0, 0, 1, 0, 0, 1];
  const joined = bake([...first, 1, 1, 0, 1, 1, 0], [...triangle, ...triangle]);
  assert.equal(joined.coveredTexels, 64);
  joined.texture.dispose();
  assert.throws(() => bake([...first, 0.001, 0, 0.002, 0, 0, 0.002], [...triangle, ...triangle]), /overlapping/);
  assert.throws(() => bake([...first, 1, 1, 0.9999, 0, 0, 1], [...triangle, ...triangle]), /overlapping/);
  assert.throws(() => bake([0, 0, 0.001, 0, 0, 0.001]), /no texel centres/);
  assert.throws(() => bake([0, 0, 2, 0, 0, 1]), /outside/);
  assert.throws(() => bake([0, 0, 0.5, 0.5, 1, 1]), /degenerate UV/);
  assert.throws(() => bake(first, Array(9).fill(0)), /degenerate surface/);
});

test('static receiver, light inputs, allocation and ray budgets are checked', () => {
  const mesh = plane();
  const error = e => e instanceof World3DError && ['WORLD3D_INPUT_INVALID', 'WORLD3D_BUDGET'].includes(e.code);
  assert.throws(() => bakeLightMap3D(new InstancedMesh3D(mesh.geometry, mesh.material, 2), mesh, settings), error);
  for (const option of [
    { size: 0 },
    { size: 2049 },
    { padding: 33 },
    { rays: 1025 },
    { rays: 0 },
    { channel: 2 },
    { reach: 0 },
    { seed: -1 },
    { filter: true },
    { layerMask: 1.2 },
    { albedo: [] },
    { sun: false },
    { sky: null },
    { channel: null },
    { rays: null },
    { bounces: 2 },
    { sky: [-1, 0, 0] },
    { sun: { ...direct, direction: [0, 0, 0] } }
  ]) {
    assert.throws(() => bakeLightMap3D(mesh, mesh, { ...settings, ...option }), error);
  }
});

test('a cove prototype receives colour on the wall side and sees the open sky on other facets', () => {
  const root = new Object3D();
  const source = createRockGeometry3D({ kind: 'sandstone', seed: 147, detail: 1 });
  const geometry = createLightMapGeometry3D(source, { size: 128, padding: 2 });
  const receiver = root.addChild(new Mesh3D(geometry, createRockMaterial3D({ kind: 'sandstone', vertexColors: true })));
  const wall = root.addChild(plane(8, 0xff0000).setPosition(0, 0, -1.1));
  const bake = bakeLightMap3D(receiver, root, { size: 128, padding: 2, rays: 8 });
  assert.equal(bake.triangleCount, geometry.index.count / 3 + 2);
  assert.ok(bake.coveredTexels > 1000 && bake.paddedTexels > 0);
  const bytes = pixels(bake);
  let red = 0,
    white = 0,
    occupied = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    if (!bytes[i + 3]) continue;
    occupied++;
    if (bytes[i] > bytes[i + 1] && bytes[i] > bytes[i + 2]) red++;
    if (bytes[i] === one && bytes[i + 1] === one && bytes[i + 2] === one) white++;
  }
  assert.equal(occupied, bake.coveredTexels + bake.paddedTexels);
  assert.ok(red > 100 && white > 100);
  bake.texture.dispose();
  geometry.dispose();
  source.dispose();
  receiver.material.dispose();
  wall.geometry.dispose();
  wall.material.dispose();
});

test('invalid lighting never visits scene callbacks and a disposed receiver cannot be baked', () => {
  const mesh = plane();
  let calls = 0;
  const opts = {
    ...settings,
    filter() {
      calls++;
      return true;
    }
  };
  assert.throws(() => bakeLightMap3D(mesh, mesh, { ...opts, sky: [0, 1, NaN] }), /light components/);
  assert.equal(calls, 0);
  const wall = plane();
  wall.material.dispose();
  assert.throws(() => bakeLightMap3D(wall, mesh, opts), { code: 'WORLD3D_DISPOSED' });
  mesh.geometry.dispose();
  assert.throws(() => bakeLightMap3D(mesh, mesh, opts), { code: 'WORLD3D_DISPOSED' });
  assert.equal(calls, 0);
});
