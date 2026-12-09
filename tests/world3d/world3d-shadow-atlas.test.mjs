// SPDX-License-Identifier: Apache-2.0
// DOM-free shadow planning and preservation of the original browser frame block.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import * as world from '@egret/engine/world3d';
import {
  FRAME_BLOCK_FLOATS_3D,
  FRAME_OFFSETS_3D as F,
  cascadeSplits3D,
  planShadows3D
} from '../../packages/engine/dist/web/world3d/frame3D.js';

const {
  Mesh3D,
  RenderList3D,
  Scene3D,
  createBoxGeometry3D,
  createDirectionalLight3D,
  createOrthographicCamera3D,
  createPerspectiveCamera3D,
  createPointLight3D,
  createSpotLight3D,
  createStandardMaterial3D
} = world;
const atlasSize = 1024;

function fixture(kind, projection = 'perspective') {
  const scene = new Scene3D();
  const camera =
    projection === 'orthographic'
      ? createOrthographicCamera3D({ height: 18, aspect: 1.5, near: 0.5, far: 64 })
      : createPerspectiveCamera3D({ fov: 60, aspect: 1.5, near: 0.5, far: 64 });
  camera.setPosition(3, 6, 10).lookAt(0, 0, -9);
  const lights = [];
  const lamp =
    kind === 'point'
      ? createPointLight3D({ range: 32, castShadow: true })
      : kind === 'spot'
        ? createSpotLight3D({ range: 42, castShadow: true })
        : createDirectionalLight3D({ castShadow: true });
  lamp.name = 'primary';
  lamp.setPosition(5, 12, 6).lookAt(0, 0, -8);
  Object.assign(lamp.shadow, {
    near: 0.5,
    far: 48,
    extent: 13,
    radius: 2,
    bias: 0.0003,
    normalBias: 0.04,
    cascades: kind === 'cascade' ? 4 : 1,
    cascadeDistance: 40,
    cascadeLambda: 0.65
  });
  lights.push(lamp);
  if (kind === 'point') {
    const extra = createPointLight3D({ range: 8 });
    extra.setPosition(3, 7, 10);
    extra.name = 'unshadowed';
    lights.push(extra);
  } else if (kind === 'directional') {
    const extra = createSpotLight3D({ range: 30, castShadow: true });
    extra.name = 'secondary spot';
    extra.setPosition(-8, 8, 3).lookAt(0, 0, -8);
    lights.push(extra);
  }
  scene.addChild(camera);
  for (const light of lights) scene.addChild(light);
  const geometry = createBoxGeometry3D({ width: 2, height: 2, depth: 2 });
  const material = createStandardMaterial3D({});
  for (const [i, xyz] of [
    [0, [0, 0, -2]],
    [1, [1, 2, -14]],
    [2, [-9, 2, -27]],
    [3, [60, 0, -3]],
    [4, [5, 17, 6]],
    [5, [6, 12, 20]],
    [6, [-8, 12, 6]]
  ]) {
    const mesh = new Mesh3D(geometry, material);
    mesh.name = 'caster-' + i;
    mesh.setPosition(...xyz);
    mesh.castShadow = true;
    scene.addChild(mesh);
  }
  const list = new RenderList3D();
  list.autoInstanceThreshold = 0;
  list.build(scene, camera);
  return { list, camera, lamp };
}

function browser(list, camera, flipY = false, enabled = true) {
  const data = new Float32Array(FRAME_BLOCK_FLOATS_3D).fill(-17);
  const slots = new Map([[{}, 99]]);
  const plans = planShadows3D(data, list, atlasSize, enabled, flipY, slots, camera);
  return { data, slots, plans };
}

function referenceDigest({ data, slots, plans }) {
  // Quantize to six decimal places for portable libm rounding across host builds.
  const values = [...data].map(n => Math.round(n * 1e6));
  const rows = plans.map(tile => [
    tile.light.name,
    tile.slot,
    tile.x,
    tile.y,
    tile.tile,
    tile.casters.map(mesh => mesh.name)
  ]);
  return createHash('sha256')
    .update(JSON.stringify([values, [...slots].map(([light, slot]) => [light.name, slot]), rows]))
    .digest('hex');
}

test('shadow frame writes, slot placement and caster membership match pre-extraction fixture', () => {
  const expected = {
    directional: 'cf117c9672c009ca2957ea2befa4aba84ebeec80cc7a2de6ff0c863a4935ec3a',
    spot: '733bae21554a51a7f7e8ec7a9e19a9f0bf5403de118ab7336680535941c74fa5',
    cascade: '1e7ce1e26a19df8cf3748e3f0703edf2970aec2b2c3553d4b73986cfe13d138d',
    ortho: '5c88763501a9f4dd8c4594e87a5002ded1ab8ad5265d2378dae6f3bdd7f73c21',
    point: 'b2e984c03b7299f9cbb2f4dcd6c5d84bc99fd7bcc98c565963dbd8fd1cda34c2'
  };
  const actual = {};
  for (const [name, kind, projection] of [
    ['directional', 'directional'],
    ['spot', 'spot'],
    ['cascade', 'cascade'],
    ['ortho', 'cascade', 'orthographic'],
    ['point', 'point']
  ]) {
    const { list, camera } = fixture(kind, projection);
    actual[name] = referenceDigest(browser(list, camera));
  }
  assert.deepEqual(actual, expected);
});

test('shared planner exposes original shadow atlas tiles and native-readable receiver metadata', () => {
  assert.equal(typeof world.planShadowAtlas3D, 'function');
  assert.equal(world.cascadeSplits3D, cascadeSplits3D);
  for (const [kind, projection, expectedKinds] of [
    ['directional', 'perspective', ['directional', 'spot']],
    ['spot', 'perspective', ['spot']],
    ['cascade', 'perspective', Array(4).fill('directional')],
    ['cascade', 'orthographic', Array(4).fill('directional')],
    ['point', 'perspective', Array(4).fill('point')]
  ]) {
    const { list, camera, lamp } = fixture(kind, projection);
    const reusedSlots = new Map([[{}, 99]]);
    const plan = world.planShadowAtlas3D(list, atlasSize, true, camera, reusedSlots);
    assert.equal(plan.slots, reusedSlots);
    const gl = browser(list, camera);
    const top = browser(list, camera, true);
    assert.deepEqual([...plan.slots], [...gl.slots]);
    assert.deepEqual(
      plan.tiles.map(tile => tile.light.lightType),
      expectedKinds
    );
    assert.ok(plan.tiles.some(tile => tile.casters.length));
    assert.ok(plan.tiles.some(tile => !tile.casters.some(mesh => mesh.name === 'caster-3')));
    for (const [i, tile] of plan.tiles.entries()) {
      const old = gl.plans[i];
      assert.deepEqual(
        [tile.light, tile.slot, tile.x, tile.y, tile.tile, tile.matrix, tile.casters],
        [old.light, old.slot, old.x, old.y, old.tile, old.matrix, old.casters]
      );
      assert.deepEqual([...tile.matrix], [...gl.data.slice(F.shadowMatrix + i * 16, F.shadowMatrix + (i + 1) * 16)]);
      assert.deepEqual(
        [Math.fround(tile.bias), Math.fround(tile.normalBias), Math.fround(tile.radiusPixels / atlasSize), 0],
        [...gl.data.slice(F.shadowParams + 4 * i, F.shadowParams + 4 * i + 4)]
      );
      const x = (i & 1) / 2,
        y = (i >> 1) / 2;
      assert.deepEqual([...gl.data.slice(F.shadowRect + i * 4, F.shadowRect + (i + 1) * 4)], [x, y, 0.5, 0.5]);
      assert.deepEqual([...top.data.slice(F.shadowRect + i * 4, F.shadowRect + (i + 1) * 4)], [x, y + 0.5, 0.5, -0.5]);
    }
    if (kind === 'cascade') {
      const { light, index, splits, blend } = plan.cascade;
      assert.equal(light, lamp);
      assert.equal(index, list.directionalLights.indexOf(lamp));
      assert.deepEqual(splits, cascadeSplits3D(camera.near, 40, 4, projection === 'orthographic' ? 0 : 0.65));
      assert.equal(blend, 0.1);
      assert.deepEqual(splits.map(Math.fround), [...gl.data.slice(F.cascadeSplits, F.cascadeSplits + 4)]);
      assert.deepEqual([...gl.data.slice(F.cascadeInfo, F.cascadeInfo + 3)], [index, 4, Math.fround(blend)]);
      assert.equal(plan.tiles[0].normalBias, lamp.shadow.normalBias);
      if (projection === 'orthographic') assert.equal(plan.tiles[3].normalBias, plan.tiles[0].normalBias);
      else assert.ok(plan.tiles[3].normalBias > plan.tiles[0].normalBias);
    } else assert.equal(plan.cascade, undefined);
    if (kind === 'point') {
      assert.equal(plan.point.light, lamp);
      assert.equal(plan.point.index, list.pointLights.indexOf(lamp));
      assert.equal(plan.point.slot, 0);
      assert.deepEqual([...gl.data.slice(F.pointShadow, F.pointShadow + 2)], [plan.point.index, 0]);
    } else assert.equal(plan.point, undefined);
  }
});

test('disabled or casterless shadow plans clear slot metadata without clearing unrelated frame lanes', () => {
  const { list, camera } = fixture('cascade');
  const slots = new Map([[{}, 99]]);
  const plan = world.planShadowAtlas3D(list, atlasSize, false, camera, slots);
  assert.equal(plan.tiles.length, 0);
  assert.equal(slots.size, 0);
  assert.equal(plan.cascade, undefined);
  assert.equal(plan.point, undefined);
  const disabled = browser(list, camera, false, false);
  assert.equal(disabled.data[F.shadowMatrix], -17);
  assert.deepEqual(
    [...disabled.data.slice(F.cascadeSplits, F.pointShadow + 4)],
    [0, 0, 0, 0, -1, 0, 0, 0, -1, 0, -17, -17]
  );
  list.shadowCasters.length = 0;
  assert.deepEqual(world.planShadowAtlas3D(list, atlasSize, true, camera).tiles, []);
});

test("shadow.mapSize is each light's tile edge at its quarter's corner, capped at the quarter; 0 fills the quarter", () => {
  for (const make of [createDirectionalLight3D, createPointLight3D, createSpotLight3D])
    assert.equal(make().shadow.mapSize, 0, 'a light that never sets it keeps the automatic tile');
  const quarter = atlasSize / 2;
  for (const [mapSize, edge] of [
    [0, quarter],
    [256, 256],
    [300.7, 300],
    [quarter, quarter],
    [5000, quarter],
    [Infinity, quarter],
    [0.25, 1],
    [-3, quarter],
    [NaN, quarter]
  ]) {
    const { list, camera, lamp } = fixture('directional');
    lamp.shadow.mapSize = mapSize;
    const plan = world.planShadowAtlas3D(list, atlasSize, true, camera);
    assert.deepEqual(
      plan.tiles.map(tile => [tile.light.name, tile.x, tile.y, tile.tile]),
      [
        ['primary', 0, 0, edge],
        ['secondary spot', quarter, 0, quarter]
      ],
      'mapSize ' + mapSize
    );
    // The filter radius stays in atlas texels whatever the tile.
    assert.equal(plan.tiles[0].radiusPixels, 2);
  }
  const point = fixture('point');
  point.lamp.shadow.mapSize = 128;
  assert.deepEqual(
    world.planShadowAtlas3D(point.list, atlasSize, true, point.camera).tiles.map(tile => [tile.x, tile.y, tile.tile]),
    [
      [0, 0, 128],
      [quarter, 0, 128],
      [0, quarter, 128],
      [quarter, quarter, 128]
    ]
  );
});

test('cascades snap their centres to the texels of the tile shadow.mapSize gives them', () => {
  for (const [mapSize, edge] of [
    [0, atlasSize / 2],
    [200, 200]
  ]) {
    const { list, camera, lamp } = fixture('cascade');
    lamp.shadow.mapSize = mapSize;
    const plan = world.planShadowAtlas3D(list, atlasSize, true, camera);
    assert.equal(plan.tiles.length, 4);
    for (const tile of plan.tiles) {
      assert.equal(tile.tile, edge);
      // The world origin lies on the rotation-only frame's axis, so it lands on a whole texel of a snapped tile.
      const m = tile.matrix;
      for (const [row, ndc] of [
        [0, m[12]],
        [1, m[13]]
      ]) {
        const texel = (ndc * 0.5 + 0.5) * edge;
        assert.ok(Math.abs(texel - Math.round(texel)) < 0.02, `row ${row} of a ${edge} tile at texel ${texel}`);
      }
    }
  }
});

test("scene documents keep a light's tile edge; documents of earlier engines keep the automatic tile", () => {
  const scene = new Scene3D();
  const spot = createSpotLight3D({ castShadow: true });
  spot.name = 'spot';
  spot.shadow.mapSize = 384;
  const sun = createDirectionalLight3D({ castShadow: true });
  sun.name = 'sun';
  scene.addChild(spot);
  scene.addChild(sun);
  const saved = JSON.parse(JSON.stringify(world.serializeScene3D(scene)));
  const sizes = document => {
    const restored = world.deserializeScene3D(document);
    try {
      return ['spot', 'sun'].map(name => restored.root.getObjectByName(name).shadow.mapSize);
    } finally {
      restored.dispose();
    }
  };
  assert.deepEqual(sizes(saved), [384, 0]);
  const copy = spot.clone();
  assert.equal(copy.shadow.mapSize, 384);
  // Before renderers read it, every light was saved with the unread default of 1024 inside `shadow`.
  const earlier = JSON.parse(JSON.stringify(saved));
  for (const node of earlier.nodes)
    if (node.type === 'light') {
      delete node.shadowMapSize;
      node.shadow.mapSize = 1024;
    }
  assert.deepEqual(sizes(earlier), [0, 0]);
});
