// SPDX-License-Identifier: Apache-2.0
// CPU selection, render lists and a separately authored collision shape through the public entry.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Lod3D,
  Mesh3D,
  Object3D,
  RenderList3D,
  Scene3D,
  SparseLod3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createPhysicsWorld3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';

const sources = [0, 2, 4, 5];
const levels = (ready = sources) =>
  sources.map(source => ({
    source,
    distance: 10 * source,
    object: new Object3D(),
    ready: ready.includes(source)
  }));
const invalid = { code: 'WORLD3D_INPUT_INVALID' };

test('Sparse sources keep their numbers and skip missing thresholds in both directions', () => {
  const lod = new SparseLod3D(levels());
  assert.ok(lod instanceof Lod3D);
  assert.deepEqual([lod.currentSource, lod.wantedSource, lod.pending], [-1, -1, undefined]);
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 100].map(n => lod.sourceFor(n)),
    [0, 0, 2, 2, 4, 5, 5]
  );
  lod.hysteresis = 0.1;
  lod.updateWorldMatrix();
  const shown = distance => {
    lod.select(0, 0, distance);
    assert.equal(lod.levels.filter(level => level.object.visible).length, 1);
    assert.ok(lod.levels[lod.currentLevel].object.visible);
    assert.equal(lod.currentSource, lod.wantedSource);
    assert.equal(lod.currentSource, sources[lod.currentLevel]);
    assert.equal(lod.pending, undefined);
    return lod.currentSource;
  };
  assert.deepEqual(
    [1, 10, 20.9, 21, 19.1, 20, 30, 42, 55, 48, 47, 37, 18].map(shown),
    [0, 0, 0, 2, 2, 2, 2, 4, 5, 5, 4, 2, 0]
  );
});

test('Pending levels survive threshold jitter, never a teleport, cancellation or group change', () => {
  const lod = new SparseLod3D(levels([0, 5]));
  lod.hysteresis = 0.1;
  lod.updateWorldMatrix();
  const step = z => {
    lod.select(0, 0, z);
    return [lod.currentSource, lod.wantedSource, lod.pending?.source];
  };
  assert.deepEqual(step(1), [0, 0, undefined]);
  assert.deepEqual(step(22), [0, 2, 2]);
  const first = lod.pending;
  assert.ok(Object.isFrozen(first));
  assert.deepEqual(step(19.1), [0, 2, 2]);
  assert.equal(lod.pending, first);
  assert.equal(lod.levelFor(0, 0, 200), 3);
  assert.equal(lod.pending, first, 'a secondary query cannot supersede a load');
  assert.deepEqual(step(45), [0, 4, 4]);
  const second = lod.pending;
  assert.equal(lod.commit(first), false);
  assert.deepEqual(step(160), [5, 5, undefined]);
  assert.equal(lod.commit(second), false);
  assert.equal(lod.evict(5), false, 'the current fallback is protected');
  assert.deepEqual(step(25), [5, 2, 2]);
  assert.notEqual(lod.pending, first);
  assert.equal(lod.commit(first), false, 'same source after leaving and returning');
  assert.equal(lod.cancel({ source: 2 }), false);
  const failed = lod.pending;
  assert.equal(lod.cancel(failed), true);
  assert.equal(lod.pending, undefined);
  assert.deepEqual(step(26), [5, 2, 2]);
  assert.equal(lod.commit(failed), false);
  const retry = lod.pending;
  const copy = lod.clone();
  copy.updateWorldMatrix();
  copy.select(0, 0, 26);
  assert.equal(copy.wantedSource, 2);
  assert.equal(copy.currentSource, 0);
  assert.equal(copy.hysteresis, lod.hysteresis);
  assert.notEqual(copy.levels[0].object, lod.levels[0].object);
  assert.equal(copy.commit(retry), false);
  assert.equal(lod.commit(copy.pending), false);
  assert.equal(lod.commit(retry), true);
  assert.equal(lod.commit(retry), false);
  assert.equal(lod.currentSource, 5, 'no mid-frame switch');
  assert.deepEqual(step(26), [2, 2, undefined]);
  assert.equal(lod.evict(5), true);
  assert.deepEqual(step(200), [2, 5, 5]);
  assert.equal(lod.evict(2), false);
  assert.equal(lod.evict(3), false);
  assert.deepEqual(step(0), [0, 0, undefined]);
});

test('Main, secondary and filtered lists rebuild color and shadow draws without changing collision', () => {
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 55, aspect: 1, near: 0.1, far: 250 });
  const material = createUnlitMaterial3D();
  const geometry = createBoxGeometry3D();
  const list = new RenderList3D();
  const main = new RenderList3D();
  const lod = scene.addChild(new SparseLod3D(levels([0, 5])));
  const meshes = lod.levels.map(({ object }) => {
    const mesh = object.addChild(new Mesh3D(geometry, material));
    mesh.castShadow = true;
    return mesh;
  });
  const physics = createPhysicsWorld3D();
  const body = physics.createBody({ type: 'static', node: lod, shape: { type: 'box', halfExtents: [1, 1, 1] } });
  const draw = (target, z, index, filter) => {
    camera.setPosition(0, 0, z).lookAt(0, 0, 0);
    target.build(scene, camera, filter);
    assert.deepEqual(
      target.opaque.map(item => item.mesh),
      [meshes[index]]
    );
    assert.deepEqual(target.shadowCasters, [meshes[index]]);
    const hit = physics.raycast([0, 0, 10], [0, 0, -1]);
    assert.equal(hit.body, body);
    assert.equal(hit.distance, 9);
  };
  try {
    draw(main, 45, 0);
    const ticket = lod.pending;
    camera.choosesLevels = false;
    draw(list, -100, 3);
    draw(list, -25, 0);
    camera.choosesLevels = true;
    draw(list, -100, 3, { layerMask: camera.layerMask, hidden: [] });
    assert.equal(lod.currentSource, 0);
    assert.equal(lod.pending, ticket);
    assert.equal(main.opaque[0].mesh, meshes[0]);
    assert.equal(main.shadowCasters[0], meshes[0]);
    assert.equal(lod.commit(ticket), true);
    draw(main, -45, 2);
    assert.equal(lod.evict(0), true);
    draw(main, 5, 2);
    assert.equal(lod.pending.source, 0);
    assert.equal(lod.commit(lod.pending), true);
    main.clear();
    draw(main, 5, 0);
    assert.equal(lod.pending, undefined);
  } finally {
    main.clear();
    list.clear();
    physics.removeBody(body);
    geometry.dispose();
    material.dispose();
  }
});

test('Reused color and shadow batches contain only the sources selected on this build', () => {
  const fine = createBoxGeometry3D({ widthSegments: 4 });
  const coarse = createBoxGeometry3D();
  const material = createUnlitMaterial3D();
  const scene = new Scene3D();
  const list = new RenderList3D();
  list.autoInstanceThreshold = 2;
  const camera = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 100 });
  camera.setPosition(0, 0, 30).lookAt(0, 0, 0);
  const groups = [-2, 2].map(x => {
    const lod = scene.addChild(
      new SparseLod3D(
        [fine, coarse].map((geometry, i) => {
          const object = new Mesh3D(geometry, material);
          object.castShadow = true;
          return { source: i * 2, distance: i * 20, object, ready: i === 0 };
        })
      )
    );
    return lod.setPosition(x, 0, 0);
  });
  function check(expected) {
    list.build(scene, camera);
    assert.equal(list.opaque.length, expected);
    assert.equal(list.shadowCasters.length, expected);
    for (const mesh of list.shadowCasters) list.stampDrawn(mesh);
    for (const lod of groups) {
      for (const { object } of lod.levels) assert.equal(object.lastDrawnBuild === list.lastBuild, object.visible);
    }
    if (expected === 1) {
      for (const mesh of [list.opaque[0].mesh, list.shadowCasters[0]]) {
        assert.equal(mesh.geometry, groups[0].levels[groups[0].currentLevel].object.geometry);
        assert.equal(mesh.count, 2);
        assert.deepEqual(
          new Set([mesh.instanceMatrices[12], mesh.instanceMatrices[28]]),
          new Set(groups.map(group => group.position[0]))
        );
      }
    } else {
      const active = groups.map(group => group.levels[group.currentLevel].object);
      assert.deepEqual(new Set(list.opaque.map(item => item.mesh)), new Set(active));
      assert.deepEqual(new Set(list.shadowCasters), new Set(active));
    }
  }
  try {
    check(1);
    assert.equal(groups[0].commit(groups[0].pending), true);
    check(2);
    assert.equal(groups[1].commit(groups[1].pending), true);
    check(1);
    groups[0].setPosition(4, 0, 0);
    camera.setPosition(0, 0, 15);
    check(1);
    camera.setPosition(0, 0, 30);
    check(1);
  } finally {
    list.clear();
    fine.dispose();
    coarse.dispose();
    material.dispose();
  }
});

test('Sparse plans admit only ordered sources and keep one ready object before the first choice', () => {
  const lod = new SparseLod3D(levels([2, 5]));
  assert.equal(lod.evict(2), true);
  assert.equal(lod.evict(5), false);
  assert.deepEqual(
    lod.children.map(obj => obj.visible),
    [false, false, false, true]
  );
  lod.select(0, 0, 0);
  assert.equal(lod.currentSource, 5);
  assert.equal(lod.pending.source, 0);
  for (const n of [-1, NaN, Infinity, 2.1, '2']) assert.throws(() => lod.sourceFor(n), invalid);
  assert.throws(() => lod.addLevel(new Object3D(), 80), invalid);
  assert.throws(() => lod.addScreenLevel(new Object3D(), 0.1), invalid);
  assert.throws(() => new SparseLod3D([]), invalid);
  assert.throws(() => new SparseLod3D(levels([])), invalid);
  const [base, next] = levels();
  for (const change of [
    { source: 0 },
    { source: -2 },
    { source: 1.5 },
    { distance: 0 },
    { distance: Infinity },
    { ready: 'yes' },
    { object: base.object },
    { object: new Scene3D() }
  ]) {
    assert.throws(() => new SparseLod3D([base, { ...next, ...change }]), invalid);
    assert.equal(base.object.parent, undefined, 'a rejected plan did not attach its first child');
  }
  assert.throws(() => new SparseLod3D([next]), invalid);
  assert.throws(() => new SparseLod3D(Array(33).fill(base)), { code: 'WORLD3D_BUDGET' });
});
