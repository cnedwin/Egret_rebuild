// SPDX-License-Identifier: Apache-2.0
// Normals on the borders of a height field: the slope at the edge of one field, and tiles of a streamed terrain that
// shade their shared borders from both sides. No GPU is involved.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  World3DError,
  createHeightField3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  createTerrain3D,
  createTerrainStream3D
} from '@egret/engine/world3d';

const code = value => error => error instanceof World3DError && error.code === value;
const degrees = (a, b) =>
  (Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b)))) * 180) /
  Math.PI;
// Steep, curved ground, so that a slope taken from one side only is visibly wrong.
const hills = (x, z) => 5 * Math.sin(x * 0.23 + 0.4) * Math.cos(z * 0.19) + 0.02 * x * z;

test('a field keeps its slope at and past its edges', () => {
  const field = createHeightField3D({ columns: 9, rows: 9, width: 8, depth: 8, sample: (x, z) => x + 0.5 * z });
  const expected = field.normalAt(0, 0);
  for (const [x, z] of [
    [4, 0],
    [-4, 0],
    [0, 4],
    [0, -4],
    [4, 4],
    [-4, 4],
    [-3.5, 0],
    [3.25, -3.75],
    [9, 0]
  ])
    assert.ok(degrees(field.normalAt(x, z), expected) < 1e-4, `${x}, ${z}: ${field.normalAt(x, z)}`);
});

test('the heights beyond a field are asked for only outside it, and an unanswered side is left out', () => {
  const field = createHeightField3D({ columns: 7, rows: 5, width: 1.3, depth: 0.7, sample: (x, z) => x - z });
  const asked = [];
  const beyond = (x, z) => {
    asked.push([x, z]);
    return x > 0 ? x - z + 1 : undefined;
  };
  for (let row = 1; row < 4; row++)
    for (let column = 1; column < 6; column++) field.normalAt(field.columnX(column), field.rowZ(row), [], beyond);
  assert.equal(asked.length, 0);
  const cell = field.cellWidth;
  const right = field.normalAt(0.65, 0, [], beyond),
    left = field.normalAt(-0.65, 0, [], beyond);
  assert.equal(asked.length, 2);
  assert.ok(Math.abs(asked[0][0] - 0.65 - cell) < 1e-9);
  assert.ok(degrees(left, [-1, 1, 1]) < 1e-4);
  assert.ok(degrees(right, [-(2 * cell + 1) / (2 * cell), 1, 1]) < 1e-4);
  assert.throws(() => field.normalAt(0.65, 0, [], () => NaN), code('WORLD3D_INPUT_INVALID'));
});

const size = 16,
  cells = 16;
const tileField = (x, z) =>
  createHeightField3D({
    columns: cells + 1,
    rows: cells + 1,
    width: size,
    depth: size,
    sample: (px, pz) => hills((x + 0.5) * size + px, (z + 0.5) * size + pz)
  });
const whole = createHeightField3D({
  columns: 3 * cells + 1,
  rows: 3 * cells + 1,
  width: 3 * size,
  depth: 3 * size,
  sample: (x, z) => hills(x + size / 2, z + size / 2)
});
// The whole field is centered on the middle tile.
const wholeNormal = (x, z) => whole.normalAt(x - size / 2, z - size / 2);

/** The largest angle between a drawn normal and the one of the undivided ground, over all vertices of all tiles. */
function worst(stream, inside) {
  let most = 0;
  for (const tile of stream.tiles)
    for (const chunk of tile.terrain.children) {
      const position = chunk.geometry.getAttribute('position').data,
        normal = chunk.geometry.getAttribute('normal').data;
      for (let i = 0; i < position.length; i += 3) {
        const x = position[i] + tile.center[0],
          z = position[i + 2] + tile.center[1];
        if (!inside(x, z)) continue;
        most = Math.max(most, degrees([normal[i], normal[i + 1], normal[i + 2]], wholeNormal(x, z)));
      }
    }
  return most;
}
// The outer border of the nine tiles has no neighbour to ask.
const inner = (x, z) => x > -size + 1e-6 && x < 2 * size - 1e-6 && z > -size + 1e-6 && z < 2 * size - 1e-6;

async function streamed(seamlessNormals, order) {
  const waiting = new Map();
  const material = createStandardMaterial3D();
  const stream = createTerrainStream3D({
    tileSize: size,
    viewDistance: size * 0.6,
    loadsPerUpdate: 32,
    seamlessNormals,
    load: (x, z) => new Promise(resolve => waiting.set(x + ',' + z, () => resolve(tileField(x, z)))),
    material,
    terrain: {
      chunkCells: 8,
      levels: 3,
      colorAt: (height, slope, x, z, out) => {
        out[0] = slope;
      }
    }
  });
  stream.update(size / 2, size / 2);
  // The corners lie farther than the sides.
  stream.viewDistance = size * 0.8;
  stream.update(size / 2, size / 2);
  assert.equal(waiting.size, 9);
  for (const key of order) {
    waiting.get(key)();
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(stream.lastFailure, undefined);
  return stream;
}
const forward = [];
for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) forward.push(x + ',' + z);

test('streamed tiles shade their borders like the undivided ground, in any order of arrival', async () => {
  const separate = await streamed(undefined, forward);
  assert.ok(worst(separate, inner) > 3, `tiles on their own differ by ${worst(separate, inner)} degrees`);
  separate.dispose();
  for (const order of [
    forward,
    [...forward].reverse(),
    ['0,0', '1,1', '-1,-1', '0,1', '1,0', '-1,0', '0,-1', '-1,1', '1,-1']
  ]) {
    const stream = await streamed(true, order);
    assert.equal(stream.tiles.length, 9);
    const most = worst(stream, inner);
    assert.ok(most < 0.05, `${order}: ${most} degrees`);
    // The levels built so far agree too, and a color made from the slope follows its normal.
    for (const tile of stream.tiles) tile.terrain.lodBias = -8;
    stream.updateWorldMatrices();
    const camera = createPerspectiveCamera3D({});
    for (const tile of stream.tiles) tile.terrain.update(camera);
    assert.ok(worst(stream, inner) < 0.05);
    for (const tile of stream.tiles)
      for (const chunk of tile.terrain.children) {
        const normal = chunk.geometry.getAttribute('normal').data,
          color = chunk.geometry.getAttribute('color').data;
        for (let i = 0; i < normal.length; i += 3) assert.ok(Math.abs(color[i] - (1 - normal[i + 1])) < 1e-5);
      }
    stream.dispose();
  }
});

test('a border callback that disposes the stream cannot publish an already unloaded tile', () => {
  const events = [];
  const stream = createTerrainStream3D({
    tileSize: size,
    viewDistance: 1,
    loadsPerUpdate: 4,
    seamlessNormals: true,
    load: tileField,
    material: createStandardMaterial3D(),
    terrain: {
      chunkCells: 8,
      levels: 1,
      colorAt() {
        if (stream.tiles.length === 2) stream.dispose();
      }
    },
    onLoad: tile => events.push('load ' + tile.x),
    onUnload: tile => events.push('unload ' + tile.x)
  });
  stream.update(size / 2, size / 2);
  stream.update(size, size / 2);
  assert.equal(stream.tiles.length, 0);
  assert.equal(stream.pendingCount, 0);
  assert.deepEqual(events, ['load 0', 'unload 0', 'unload 1']);
});

test('a late neighbour rewrites only the shared border', () => {
  let arrived = false;
  const field = tileField(0, 0),
    neighbour = tileField(1, 0);
  const terrain = createTerrain3D(field, createStandardMaterial3D(), {
    chunkCells: 8,
    levels: 1,
    beyond: (x, z) => (arrived && x > size / 2 ? neighbour.heightAt(x - size, z) : undefined)
  });
  const chunks = terrain.children.map(chunk => chunk.geometry);
  const before = chunks.map(geometry => ({
    version: geometry.getAttribute('normal').version,
    normals: geometry.getAttribute('normal').data.slice(),
    positions: geometry.getAttribute('position').version
  }));
  arrived = true;
  terrain.refreshEdge(1, 0);
  let changed = 0;
  chunks.forEach((geometry, index) => {
    const normal = geometry.getAttribute('normal'),
      position = geometry.getAttribute('position');
    const onBorder = index % 2 === 1;
    assert.equal(normal.version, before[index].version + (onBorder ? 1 : 0));
    assert.equal(position.version, before[index].positions);
    for (let i = 0; i < normal.data.length; i += 3) {
      const moved = [0, 1, 2].some(k => normal.data[i + k] !== before[index].normals[i + k]);
      if (moved) changed++;
      if (position.data[i] < size / 2) assert.equal(moved, false);
    }
  });
  // Two chunks, each with nine border samples, their nine skirt vertices and the two skirt ends.
  assert.equal(changed, 2 * (9 + 9 + 2));
  for (const [x, z] of [
    [0, 0],
    [1, 1],
    [0.5, 0.5],
    [2, 0]
  ])
    assert.throws(() => terrain.refreshEdge(x, z), code('WORLD3D_INPUT_INVALID'));
  terrain.dispose();
  terrain.refreshEdge(1, 0);
});
