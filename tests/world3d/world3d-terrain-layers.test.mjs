// SPDX-License-Identifier: Apache-2.0
// Weight maps of layered ground made from heights and slopes, and the packing of a layer's pictures. No GPU is
// involved.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TERRAIN_LAYERS3D_LIMITS,
  World3DError,
  createHeightField3D,
  createTerrainLayersMaterial3D,
  createTerrainWeights3D,
  createTextureArray3D,
  packTerrainLayer3D
} from '@egret/engine/world3d';
import { RULES, land } from '../../examples/open-world/kit/ground-land.mjs';
import { GROUND_LAYERS, paintGroundLayers } from '../../examples/open-world/kit/ground-layers.mjs';

const code = value => error => error instanceof World3DError && error.code === value;
/** The weight of one layer at a texel. */
const weight = (map, layer, column, row) => map.pages[layer >> 2][(row * map.width + column) * 4 + (layer & 3)];
const sum = (map, column, row) => {
  let total = 0;
  for (const page of map.pages) for (let c = 0; c < 4; c++) total += page[(row * map.width + column) * 4 + c];
  return total;
};
const flat = (height = 0) => createHeightField3D({ columns: 9, rows: 9, width: 8, depth: 8, sample: () => height });

test('weights fill pages of four layers and add up to 255 everywhere', () => {
  const field = createHeightField3D({ columns: 33, rows: 33, width: 512, depth: 512, sample: land });
  const map = createTerrainWeights3D(field, RULES, { width: 96, height: 64 });
  assert.equal(map.width, 96);
  assert.equal(map.height, 64);
  assert.equal(map.pages.length, 3);
  for (const page of map.pages) assert.equal(page.length, 96 * 64 * 4);
  for (let row = 0; row < 64; row++)
    for (let column = 0; column < 96; column++) assert.equal(sum(map, column, row), 255);
});

test('a map has one texel a sample unless told otherwise, and unused channels stay empty', () => {
  const map = createTerrainWeights3D(flat(), [{}, { strength: 0.5 }]);
  assert.deepEqual([map.width, map.height, map.pages.length], [9, 9, 1]);
  assert.ok(Math.abs(weight(map, 1, 4, 4) - 127.5) <= 1);
  assert.equal(weight(map, 2, 4, 4), 0);
  assert.equal(weight(map, 3, 4, 4), 0);
});

test('later layers lie over earlier ones and the first remains where none lies', () => {
  const all = createTerrainWeights3D(flat(), [{}, {}, {}]);
  assert.deepEqual(
    [0, 1, 2].map(layer => weight(all, layer, 3, 3)),
    [0, 0, 255]
  );
  const none = createTerrainWeights3D(flat(), [{ height: [50, 60] }, { height: [50, 60] }]);
  assert.deepEqual(
    [0, 1].map(layer => weight(none, layer, 3, 3)),
    [255, 0]
  );
  const over = createTerrainWeights3D(flat(), [{}, { strength: 0.8 }, { strength: 0.5 }]);
  // The third covers half, the second 0.8 of the rest, the first what is left.
  [0.1, 0.4, 0.5].forEach((expected, layer) =>
    assert.ok(Math.abs(weight(over, layer, 3, 3) / 255 - expected) < 0.01, 'layer ' + layer)
  );
});

test('height rules hold inside their range and fade out past it', () => {
  // Rises from 0 at the west edge to 16 at the east one: one metre a texel.
  const field = createHeightField3D({ columns: 17, rows: 3, width: 160, depth: 20, sample: x => x / 10 + 8 });
  const map = createTerrainWeights3D(field, [{}, { height: [6, 10], heightFade: 2 }]);
  const across = Array.from({ length: 17 }, (_, column) => weight(map, 1, column, 1));
  for (const column of [6, 8, 10]) assert.equal(across[column], 255, 'column ' + column);
  for (const column of [0, 4, 12, 16]) assert.equal(across[column], 0, 'column ' + column);
  for (const column of [5, 11]) assert.ok(across[column] > 110 && across[column] < 145, 'column ' + column);
});

test('a rule with an open end covers everything on that side', () => {
  const field = createHeightField3D({ columns: 17, rows: 3, width: 160, depth: 20, sample: x => x / 10 + 8 });
  const map = createTerrainWeights3D(field, [
    {},
    { height: [-Infinity, 6], heightFade: 2 },
    { height: [10, Infinity], heightFade: 2 }
  ]);
  const across = layer => [0, 6, 8, 10, 16].map(column => weight(map, layer, column, 1));
  assert.deepEqual([0, 1, 2].map(across), [
    [0, 0, 255, 0, 0],
    [255, 255, 0, 0, 0],
    [0, 0, 0, 255, 255]
  ]);
});

test('slope rules read the steepness of the field', () => {
  // Level to the west, 45 degrees to the east; 1 - normal.y of 45 degrees is 0.293.
  const field = createHeightField3D({ columns: 17, rows: 3, width: 16, depth: 2, sample: x => Math.max(0, x) });
  const map = createTerrainWeights3D(field, [{}, { slope: [0.25, 0.35], slopeFade: 0 }, { slope: [0.5, 1] }]);
  assert.equal(weight(map, 1, 2, 1), 0);
  assert.equal(weight(map, 1, 14, 1), 255);
  assert.equal(weight(map, 2, 14, 1), 0);
});

test('patches leave about the stated share bare and a mask has the last word', () => {
  const field = createHeightField3D({ columns: 3, rows: 3, width: 400, depth: 400, sample: () => 0 });
  const covered = amount => {
    const map = createTerrainWeights3D(field, [{}, { patches: { size: 8, amount } }], { width: 128, height: 128 });
    let total = 0;
    for (let i = 1; i < map.pages[0].length; i += 4) total += map.pages[0][i] / 255;
    return total / (128 * 128);
  };
  const [little, half, much] = [0.2, 0.5, 0.8].map(covered);
  assert.ok(little > 0.75 && half > 0.35 && half < 0.65 && much < 0.25, [little, half, much].join(' '));
  assert.equal(covered(1), 0);
  const seen = [];
  const map = createTerrainWeights3D(flat(3), [
    {},
    {
      mask: (x, z, height, slope) => {
        seen.push([height, slope]);
        return x < 0 ? 7 : -2;
      }
    }
  ]);
  assert.deepEqual([weight(map, 1, 1, 4), weight(map, 1, 7, 4)], [255, 0]);
  assert.ok(seen.every(([height, slope]) => height === 3 && Math.abs(slope) < 1e-9));
});

test('maps of neighbouring tiles agree on their shared border', () => {
  const tiles = [0, 64].map(center =>
    createHeightField3D({ columns: 33, rows: 33, width: 64, depth: 64, sample: (x, z) => land(x + center, z - 100) })
  );
  const rules = RULES.map(({ mask, ...rule }) => rule);
  // Heights past a tile come from the field next to it, as a streamed terrain finds them.
  const [west, east] = tiles.map((field, index) => {
    const side = index === 0 ? 64 : -64;
    return createTerrainWeights3D(field, rules, {
      width: 65,
      height: 65,
      origin: [index * 64, -100],
      beyond: (x, z) =>
        Math.abs(z) > 32 || Math.abs(x - side) > 32 ? undefined : tiles[1 - index].heightAt(x - side, z)
    });
  });
  let used = 0;
  for (let row = 0; row < 65; row++)
    for (let layer = 0; layer < RULES.length; layer++) {
      const a = weight(west, layer, 64, row),
        b = weight(east, layer, 0, row);
      assert.ok(Math.abs(a - b) <= 2, `layer ${layer} row ${row}: ${a} and ${b}`);
      if (a > 20) used |= 1 << layer;
    }
  assert.ok(used.toString(2).replaceAll('0', '').length >= 4, 'the border has several layers');
});

test('the same place fades the same in two fields of one land, whatever else each holds', () => {
  // One field reaches from 0 to 40 and the other from 0 to 400; both stand at 30 where they are compared.
  const at = top => {
    const field = createHeightField3D({
      columns: 5,
      rows: 5,
      width: 4,
      depth: 4,
      sample: (x, z) => (z < 0 ? top : 30)
    });
    return weight(createTerrainWeights3D(field, [{}, { height: [31, 300] }]), 1, 2, 4);
  };
  assert.equal(at(40), at(400));
  assert.ok(at(40) > 20 && at(40) < 235, 'inside the fade');
});

test('unusable rules are refused by name', () => {
  const field = flat(),
    refuses = (rules, options) =>
      assert.throws(() => createTerrainWeights3D(field, rules, options), code('WORLD3D_INPUT_INVALID'));
  refuses([]);
  refuses(Array.from({ length: TERRAIN_LAYERS3D_LIMITS.maxLayers + 1 }, () => ({})));
  refuses([{}, { height: [3, 1] }]);
  refuses([{}, { slope: [0.5, 0.2] }]);
  refuses([{}, { slopeFade: -1 }]);
  refuses([{}, { strength: 2 }]);
  refuses([{}, { patches: { size: 0, amount: 0.5 } }]);
  refuses([{}, { mask: () => NaN }]);
  refuses([{}], { width: 1, height: 8 });
  assert.throws(() => createTerrainWeights3D(field, [{}], { width: 5000 }), World3DError);
});

test('packing puts height with the color and bumps with roughness and occlusion', () => {
  const pixels = (...values) => Uint8Array.from([...values, ...values]);
  const { color, surface } = packTerrainLayer3D({
    width: 2,
    height: 1,
    color: pixels(10, 20, 30, 40),
    heights: pixels(50, 0, 0, 0),
    normal: pixels(60, 70, 80, 90),
    roughness: pixels(100, 0, 0, 0),
    occlusion: pixels(110, 0, 0, 0)
  });
  assert.deepEqual([...color.data], [10, 20, 30, 50, 10, 20, 30, 50]);
  assert.deepEqual([...surface.data], [60, 70, 100, 110, 60, 70, 100, 110]);
  const plain = packTerrainLayer3D({ width: 2, height: 1, color: pixels(1, 2, 3, 4) });
  assert.deepEqual([...plain.color.data.subarray(0, 4)], [1, 2, 3, 128]);
  assert.deepEqual([...plain.surface.data.subarray(0, 4)], [128, 128, 230, 255]);
  assert.throws(
    () => packTerrainLayer3D({ width: 2, height: 2, color: pixels(1, 2, 3, 4) }),
    code('WORLD3D_INPUT_INVALID')
  );
});

test('packed layers go straight into the two arrays of the material, as the guide shows', () => {
  const picture = value => ({ width: 4, height: 4, color: new Uint8Array(64).fill(value) }),
    maps = [picture(40), picture(120), picture(200)].map(packTerrainLayer3D),
    colors = createTextureArray3D(
      maps.map(map => map.color),
      { anisotropy: 8 }
    ),
    surfaces = createTextureArray3D(
      maps.map(map => map.surface),
      { colorSpace: 'linear', anisotropy: 8 }
    );
  assert.deepEqual([colors.width, surfaces.height], [4, 4]);
  const weights = createTerrainWeights3D(flat(), [{}, {}, {}], { width: 8, height: 8 }),
    material = createTerrainLayersMaterial3D({
      colors,
      surfaces,
      weights,
      layers: [{ size: 2 }, { size: 3 }, { size: 9, heightBlend: 0.2 }]
    });
  assert.equal(material.isDisposed, false);
});

test('the ground example shows each of its twelve materials somewhere', () => {
  assert.equal(GROUND_LAYERS.length, 12);
  assert.equal(RULES.length, 12);
  const field = createHeightField3D({ columns: 257, rows: 257, width: 512, depth: 512, sample: land });
  const map = createTerrainWeights3D(field, RULES);
  for (let layer = 0; layer < 12; layer++) {
    let strong = 0;
    for (let row = 0; row < 257; row++)
      for (let column = 0; column < 257; column++) if (weight(map, layer, column, row) > 128) strong++;
    assert.ok(strong > 50, GROUND_LAYERS[layer].name + ' covers ' + strong + ' texels');
  }
});

test('the painted pictures of the ground example repeat without a seam', () => {
  const size = 128,
    seeded = seed => () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  paintGroundLayers(seeded, size).forEach(({ color, surface }, index) => {
    const { name } = GROUND_LAYERS[index];
    assert.equal(color.length, size * size * 4, name);
    assert.equal(surface.length, size * size * 4, name);
    // The step from the last column or row to the first is no larger than the steps next to it.
    const step = (from, to, down) => {
      let total = 0;
      for (let i = 0; i < size; i++)
        total += Math.abs(
          color[(down ? from * size + i : i * size + from) * 4 + 3] -
            color[(down ? to * size + i : i * size + to) * 4 + 3]
        );
      return total / size;
    };
    for (const down of [false, true]) {
      let inside = 0;
      for (let k = 0; k < size - 1; k++) inside = Math.max(inside, step(k, k + 1, down));
      const seam = step(size - 1, 0, down);
      assert.ok(inside > 0.5, name + ' has relief');
      assert.ok(seam <= inside, `${name}: ${seam} across the seam, at most ${inside} inside`);
    }
  });
});
