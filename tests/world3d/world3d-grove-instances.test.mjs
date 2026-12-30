// SPDX-License-Identifier: Apache-2.0
// Public World3D entries. A recording WebGL2 stand-in observes draw calls without a graphics device.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import { createWorld3DApp } from '@egret/engine/webgl2/world3d';
import { recordCalls } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

// A fixed preset disables the automatic distance bias. Supply only the device hint at app startup.
async function automaticTier(canvas, tier) {
  if (tier === 'high') return createWorld3DApp(canvas, { backend: 'webgl2', quality: 'high' });
  const [host, key, value] =
    tier === 'low' ? [globalThis, 'matchMedia', () => ({ matches: true })] : [navigator, 'deviceMemory', 4];
  const saved = Object.getOwnPropertyDescriptor(host, key);
  Object.defineProperty(host, key, { configurable: true, value });
  try {
    return await createWorld3DApp(canvas, { backend: 'webgl2' });
  } finally {
    if (saved) Object.defineProperty(host, key, saved);
    else Reflect.deleteProperty(host, key);
  }
}

test('a shadow-only last mesh cannot take over the picture when automatic detail shortens distances', async () => {
  // An ordinary box draws 36 indices, the proxy 48, and an impostor 6. No shadow maps in these camera draws.
  const asset = model();
  const shadow = {
    geometry: w.createCylinderGeometry3D({ radiusTop: 0.4, radiusBottom: 0.5, height: 2, radialSegments: 4 }),
    material: asset.shadow.material
  };
  for (const tier of ['high', 'medium', 'low']) {
    const recording = recordingGL(),
      calls = recordCalls(recording);
    const app = await automaticTier(recording.canvas, tier);
    try {
      assert.equal(app.quality, tier);
      const camera = eye();
      function draw(model, depth, fade, shadowFrom) {
        const scene = new w.Scene3D();
        const group = w.createGroveInstances3D({
          models: new Map([['a', { ...model, shadow }]]),
          points: [point('tree', -100 * depth)],
          fade,
          shadowFrom,
          shadowDistance: 30
        });
        scene.addChild(group.root);
        calls.take();
        assert.equal(app.renderer.render(scene, camera), true);
        return calls
          .take()
          .filter(([name]) => name === 'drawElementsInstanced')
          .map(([, , count]) => count);
      }
      for (const fade of [0, 0.2]) {
        for (const [tree, depth, indices] of [
          [{ levels: [level(30)] }, 27, [36]],
          [{ levels: [level(30)] }, 35, []],
          [{ levels: [level()] }, 35, [36]],
          [{ levels: asset.levels }, 27, [36]],
          [asset, 40, [6]]
        ]) {
          const ordinary = draw(tree, depth, fade, undefined);
          assert.deepEqual(ordinary, indices, tier + ' ordinary');
          assert.deepEqual(draw(tree, depth, fade, 8), ordinary, tier + ' proxy, fade ' + fade);
        }
      }
    } finally {
      app.dispose();
    }
  }
});

function level(distance) {
  return {
    geometry: w.createBoxGeometry3D({ width: 1, height: 2, depth: 1 }),
    material: w.createStandardMaterial3D({}),
    distance
  };
}

function model() {
  const pixels = { width: 16, height: 16, data: new Uint8Array(1024).fill(200) };
  return {
    levels: [level(10), level(30)],
    shadow: level(4),
    impostor: w.createImpostor3D({
      grid: 2,
      center: [0, 0, 0],
      radius: 1.3,
      roughness: 0.8,
      color: pixels,
      normalDepth: pixels
    })
  };
}

function point(id, z, extra = {}) {
  return {
    id,
    kind: 'a',
    age: 1,
    rank: 1,
    i: 0,
    j: 0,
    spacing: 10,
    variant: 0,
    x: 0,
    y: 0,
    z,
    heading: 0,
    scale: 1000,
    tint: 900,
    ...extra
  };
}

function eye() {
  const camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 200 });
  camera.updateWorldMatrix();
  camera.updateViewMatrices();
  return camera;
}

test('a planned region builds only occupied masses and recovers stable IDs across rebuilds', () => {
  const plan = w.createGrovePlan3D({
    seed: 9,
    version: 'v1',
    layer: 'plants',
    cellCm: 100,
    species: [{ kind: 'a', weight: 1, spacingCm: 1, ages: [{ age: 1, weight: 1 }] }],
    sample: () => ({ heightCm: 20, density: 1000 })
  });
  const points = plan.region(0, 0, 4, 4);
  assert.ok(points.length > 4);
  const mesh = { levels: [level()] };
  const models = new Map([
    ['odd', mesh],
    ['even', mesh],
    ['unused', mesh]
  ]);
  const modelKey = p => (p.i % 2 ? 'odd' : 'even');
  for (const order of [points, [...points].reverse()]) {
    const grove = w.createGroveInstances3D({ points: order, models, modelKey, name: 'plot' });
    assert.equal(grove.root.parent, undefined);
    assert.equal(grove.root.name, 'plot');
    assert.equal(grove.count, order.length);
    assert.equal(grove.masses.length, 2);
    assert.deepEqual(grove.root.children, grove.masses);
    for (const mass of grove.masses) {
      const selected = order.filter(p => modelKey(p) === mass.name);
      assert.equal(mass.capacity, selected.length);
      assert.equal(mass.geometry, mesh.levels[0].geometry);
      assert.deepEqual(
        selected.map((_, i) => grove.idAt(mass, i)),
        selected.map(p => p.id)
      );
    }
  }
  const empty = w.createGroveInstances3D({ points: [], models });
  assert.equal(empty.count, 0);
  assert.equal(empty.root.numChildren, 0);
});

test('ray hits keep their IDs across block sorting, initial hiding, felling and restoration', () => {
  const scene = new w.Scene3D();
  const points = [point('far', -2500), point('side', -1000, { kind: 'b', x: 400 }), point('near', -500)];
  const models = new Map([
    ['a', model()],
    ['b', model()]
  ]);
  const grove = w.createGroveInstances3D({ points, models, blockSize: 4, visible: p => p.id !== 'near' });
  scene.addChild(grove.root);
  const ray = new w.Raycaster3D().set([0, 0, 0], [0, 0, -1]);
  const ids = () => ray.intersect(scene, { firstHitOnly: true }).map(hit => grove.idAt(hit.object, hit.instanceId));
  assert.deepEqual(ids(), ['far']);
  assert.equal(grove.setVisible('near', true), true);
  assert.deepEqual(ids(), ['near', 'far']);
  assert.equal(grove.setVisible('far', false), true);
  assert.deepEqual(ids(), ['near']);
  assert.equal(grove.setVisible('missing', true), false);
  assert.equal(grove.idAt(grove.masses[1], 0), 'side');
  assert.equal(grove.idAt(grove.masses[0], undefined), undefined);
  assert.equal(grove.idAt(grove.masses[0], 2), undefined);
  assert.equal(grove.idAt(scene, 0), undefined);
});

test('centimetres, vertical offset, tenths of degrees and thousandths reach the actual instance rows', () => {
  const points = [point('turned', -500, { x: 100, y: 25, heading: 900, scale: 1100 })];
  const models = new Map([['a', { levels: [level()] }]]);
  for (const tint of [undefined, () => [0.35, 0.75, 1]]) {
    const { masses } = w.createGroveInstances3D({ points, models, offsetY: -0.125, tint });
    const plain = w.createPlainMass3D(masses[0]);
    plain.update(eye());
    const [mesh] = plain.meshes;
    assert.equal(mesh.count, 1);
    const matrix = mesh.instanceMatrices;
    assert.deepEqual([...matrix.subarray(12, 15)], [1, 0.125, -5]);
    assert.ok(Math.abs(matrix[2] + 1.1) < 0.001 && Math.abs(matrix[8] - 1.1) < 0.001);
    const expected = tint ? tint() : [0.9, 0.9, 0.9];
    expected.forEach((value, i) => assert.ok(Math.abs(mesh.instanceColors[i] - value) < 0.01));
  }
});

test('the camera sees the model levels and impostor, never the optional shadow proxy', () => {
  const asset = model(),
    points = [point('tree', -500)],
    models = new Map([['a', asset]]);
  const scene = new w.Scene3D(),
    camera = eye(),
    list = new w.RenderList3D();
  const grove = w.createGroveInstances3D({ points, models, fade: 0, shadowFrom: 8, shadowDistance: 28 });
  scene.addChild(grove.root);
  const sun = scene.addChild(w.createDirectionalLight3D({ castShadow: true }));
  sun.setPosition(0, 10, -5).lookAt(0, 0, -5);
  Object.assign(sun.shadow, { extent: 10, near: 0.1, far: 30 });
  const [mass] = grove.masses;
  assert.deepEqual(mass.shadowDistances, [8, 8]);
  assert.equal(mass.levels[2].geometry, asset.shadow.geometry);
  assert.equal(mass.levels[2].distance, 30);
  assert.equal(asset.shadow.distance, 4);
  for (const [distance, visible] of [
    [5, asset.levels[0]],
    [20, asset.levels[1]],
    [40, asset.impostor]
  ]) {
    camera.setPosition(0, 0, distance - 5);
    camera.updateWorldMatrix();
    list.build(scene, camera);
    assert.equal(list.opaque.length, 1);
    assert.equal(list.opaque[0].geometry, visible.geometry);
    w.planShadowAtlas3D(list, 1024, true, camera);
    assert.equal(mass.stats.shadowVisible > 0, distance < 28);
  }
  for (const settings of [{}, { shadowFrom: 8, shadowDistance: 0 }]) {
    const [ordinary] = w.createGroveInstances3D({ points, models, ...settings }).masses;
    assert.equal(ordinary.levels.length, 3);
    assert.equal(ordinary.shadowDistances, undefined);
  }
});

test('a shadow threshold beyond the casting cutoff still selects the near mesh up to the cutoff', () => {
  const asset = model();
  for (const impostor of [undefined, asset.impostor]) {
    for (const shadowFrom of [25, 30, 35]) {
      const [mass] = w.createGroveInstances3D({
        points: [point('tree', -2000)],
        models: new Map([['a', { ...asset, impostor }]]),
        fade: 0,
        shadowFrom,
        shadowDistance: 25
      }).masses;
      assert.deepEqual(mass.shadowDistances, [shadowFrom, shadowFrom]);
      assert.equal(mass.levels[2].geometry, asset.shadow.geometry);
      assert.equal(mass.shadowDistance, 25);
    }
  }
});

test('two live groups share every level until the last owner releases them', () => {
  const scene = new w.Scene3D(),
    asset = model();
  const settings = { models: new Map([['a', asset]]), points: [point('tree', -500)], shadowFrom: 0 };
  const first = w.createGroveInstances3D(settings),
    next = w.createGroveInstances3D(settings);
  scene.addChild(first.root);
  scene.addChild(next.root);
  assert.equal(next.idAt(first.masses[0], 0), undefined);
  assert.deepEqual(next.masses[0].shadowDistances, [0, 0]);
  const released = w.disposeSubtree3D(first.root);
  assert.equal(first.root.parent, undefined);
  assert.equal(released.geometries.length + released.materials.length + released.textures.length, 0);
  const list = new w.RenderList3D();
  list.build(scene, eye());
  assert.equal(list.opaque[0].geometry, asset.levels[0].geometry);
  next.root.removeFromParent();
  assert.equal(asset.shadow.geometry.isDisposed, false);
  assert.equal(asset.impostor.color.isDisposed, false);
  w.disposeSubtree3D(next.root);
  for (const level of [...asset.levels, asset.shadow, asset.impostor]) {
    assert.ok(level.geometry.isDisposed && level.material.isDisposed);
  }
  assert.ok(asset.impostor.color.isDisposed && asset.impostor.normalDepth.isDisposed);
  assert.throws(() => w.createGroveInstances3D(settings), { code: 'WORLD3D_DISPOSED' });
});

test('bad points or models never publish a partial group or dispose borrowed resources', () => {
  const asset = model(),
    p = point('one', -500),
    q = point('two', -700, { kind: 'b' });
  const models = new Map([['a', asset]]);
  const create = options => w.createGroveInstances3D({ points: [p], models, ...options });
  const invalid = { code: 'WORLD3D_INPUT_INVALID' };
  for (const options of [
    { points: [p, q] },
    { points: [p, p] },
    { points: [{ ...p, heading: 3600 }] },
    { points: [{ ...p, x: NaN }] },
    { points: [{ ...p, scale: 0 }] },
    { visible: () => 1 },
    { tint: () => [1, -1, 0] },
    { modelKey: () => '' },
    { shadowFrom: -1 },
    { shadowDistance: NaN },
    { offsetY: Infinity },
    { models: new Map([['a', { ...asset, levels: [level()] }]]) },
    { models: new Map([['a', { levels: [level(4), level(3)] }]]) }
  ])
    assert.throws(() => create(options), invalid);
  assert.throws(() => create({ points: new Array(w.GROVE3D_LIMITS.maxCells + 1) }), { code: 'WORLD3D_BUDGET' });
  const full = { ...asset, levels: Array.from({ length: 7 }, (_, i) => level(i + 1)) };
  const many = new Map([['a', full]]);
  assert.equal(create({ models: many }).masses[0].levels.length, 8);
  assert.throws(() => create({ models: many, shadowFrom: 2 }), { code: 'WORLD3D_BUDGET' });
  assert.equal(asset.levels[0].geometry.isDisposed, false);
  const infinite = create({ models: new Map([['a', { levels: [level()], shadow: asset.shadow }]]), shadowFrom: 2 });
  assert.deepEqual(
    infinite.masses[0].levels.map(level => level.distance),
    [Infinity, Infinity]
  );
  assert.equal(w.createPlainMass3D(infinite.masses[0]).meshes.length, 1);
});
