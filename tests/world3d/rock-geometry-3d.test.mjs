// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRockGeometry3D, Geometry3D, World3DError } from '@egret/engine/world3d';

const kinds = ['basalt', 'sandstone', 'cobble', 'granite'];
const data = (geometry, name) => geometry.getAttribute(name).data;

test('a rock is reproducible, independently owned and safe to dispose after its instances retire', () => {
  const first = createRockGeometry3D();
  const next = createRockGeometry3D({ kind: 'granite', seed: 1, detail: 2 });
  assert.ok(first instanceof Geometry3D);
  for (const name of ['position', 'normal', 'color']) {
    assert.deepEqual(data(first, name), data(next, name));
    assert.notEqual(data(first, name).buffer, data(next, name).buffer);
  }
  assert.deepEqual(first.index.data, next.index.data);
  first.dispose();
  assert.equal(next.isDisposed, false);
  const variant = createRockGeometry3D({ seed: 2 });
  assert.notDeepEqual(data(variant, 'position'), data(next, 'position'));
  variant.dispose();
  next.dispose();
});

function checkShell(rock) {
  const pos = data(rock, 'position'),
    normals = data(rock, 'normal'),
    color = data(rock, 'color');
  const count = rock.vertexCount,
    indices = rock.index.data;
  assert.equal(pos.length, count * 3);
  assert.equal(normals.length, pos.length);
  assert.equal(color.length, pos.length);
  assert.ok(color.every(value => value > 0 && value <= 1));
  assert.ok(Math.max(...color) - Math.min(...color) > 0.1);
  let radius = 0;
  for (let i = 0; i < pos.length; i += 3) {
    radius = Math.max(radius, Math.hypot(pos[i], pos[i + 1], pos[i + 2]));
    assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-6);
    assert.ok(pos[i] * normals[i] + pos[i + 1] * normals[i + 1] + pos[i + 2] * normals[i + 2] > 0);
  }
  assert.ok(Math.abs(radius - 1) < 1e-6);
  const edges = new Set();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    for (const edge of [a * count + b, b * count + c, c * count + a]) {
      assert.ok(!edges.has(edge));
      edges.add(edge);
    }
    // Positive signed volume with the centre catches inverted and zero-area triangles.
    const x = a * 3,
      y = b * 3,
      z = c * 3;
    const volume =
      pos[x] * (pos[y + 1] * pos[z + 2] - pos[y + 2] * pos[z + 1]) +
      pos[x + 1] * (pos[y + 2] * pos[z] - pos[y] * pos[z + 2]) +
      pos[x + 2] * (pos[y] * pos[z + 1] - pos[y + 1] * pos[z]);
    assert.ok(volume > 1e-8);
  }
  for (const edge of edges) assert.ok(edges.has((edge % count) * count + Math.floor(edge / count)));
  assert.equal(count - edges.size / 2 + indices.length / 3, 2);
}

test('each level is a closed, outward, unit-radius shell with one normal per shared vertex', () => {
  for (const kind of kinds)
    for (const seed of [0, 1761, 0xffffffff]) {
      for (let detail = 0; detail <= 3; detail++) {
        const rock = createRockGeometry3D({ kind, seed, detail });
        assert.equal(rock.index.count / 3, (kind === 'basalt' ? 36 : 48) * 4 ** detail);
        checkShell(rock);
        rock.dispose();
      }
    }
});

function outline(rock) {
  const pos = data(rock, 'position'),
    extents = [];
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) {
        if (!(x || y || z)) continue;
        let extent = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
          extent = Math.max(extent, x * pos[i] + y * pos[i + 1] + z * pos[i + 2]);
        }
        extents.push(extent / Math.hypot(x, y, z));
      }
  // Each opposite pair of axis-aligned faces is equidistant from the instance origin.
  for (const index of [4, 10, 12]) assert.ok(Math.abs(extents[index] - extents[25 - index]) < 1e-6);
  return extents;
}

test('switching levels preserves the projected outline in 26 directions on fixed fixtures', () => {
  for (const kind of kinds)
    for (const seed of [0, 1761, 0xffffffff]) {
      let previous;
      for (let detail = 0; detail <= 3; detail++) {
        const rock = createRockGeometry3D({ kind, seed, detail });
        const current = outline(rock);
        if (previous) {
          const delta = Math.max(...current.map((value, i) => Math.abs(value - previous[i])));
          assert.ok(delta < [0, 0.16, 0.1, 0.065][detail], kind + ' ' + seed + ' level ' + detail + ' moved ' + delta);
        }
        previous = current;
        rock.dispose();
      }
    }
});

test('rounding suppresses sharp changes and the warm bedding tint stays local to sandstone', () => {
  const dots = {};
  for (const kind of kinds) {
    const rock = createRockGeometry3D({ kind, seed: 200, detail: 3 });
    const color = data(rock, 'color'),
      normal = data(rock, 'normal'),
      indices = rock.index.data;
    assert.equal(
      color.some((value, i) => i % 3 === 0 && value > color[i + 2]),
      kind === 'sandstone'
    );
    let least = 1;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3;
      least = Math.min(least, normal[a] * normal[b] + normal[a + 1] * normal[b + 1] + normal[a + 2] * normal[b + 2]);
    }
    dots[kind] = least;
    rock.dispose();
  }
  assert.ok(dots.cobble > 0.9 && dots.cobble > dots.granite && dots.cobble > dots.basalt);
});

test('invalid kinds, levels and unsigned seeds fail at the public boundary', () => {
  for (const options of [
    null,
    [],
    true,
    { kind: 'coal' },
    { detail: -1 },
    { detail: 4 },
    { detail: 1.1 },
    { seed: -1 },
    { seed: 0x100000000 },
    { seed: 0.5 },
    { seed: NaN },
    { seed: Infinity }
  ]) {
    assert.throws(
      () => createRockGeometry3D(options),
      error => error instanceof World3DError && error.code === 'WORLD3D_INPUT_INVALID'
    );
  }
});
