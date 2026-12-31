// SPDX-License-Identifier: Apache-2.0
// What the rest of World3D makes of a mass of still instances: rays, disposing, saving, exporting, and the builders
// that read a scene's meshes. Through the public entry; nothing is drawn.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';

const pixels = { width: 16, height: 16, data: new Uint8Array(1024).fill(200) };
function row({ impostor = true } = {}) {
  const near = w.createBoxGeometry3D({ width: 1, height: 2, depth: 1 }),
    far = w.createBoxGeometry3D({ width: 1, height: 2, depth: 1 }),
    bark = w.createStandardMaterial3D({ map: new w.Texture3D(pixels) }),
    plain = w.createStandardMaterial3D({}),
    pictures = w.createImpostor3D({
      grid: 2,
      center: [0, 0, 0],
      radius: 1.3,
      roughness: 0.8,
      color: pixels,
      normalDepth: pixels
    });
  const mass = w.createMassInstances3D({
    levels: [
      { geometry: near, material: bark, distance: 20 },
      { geometry: far, material: plain, distance: 60 },
      ...(impostor ? [{ impostor: pictures }] : [])
    ],
    capacity: 40,
    name: 'row'
  });
  for (let i = 0; i < 40; i++)
    mass.setInstance(39 - i, [0, 0, -5 - i * 5], [0, Math.SQRT1_2, 0, Math.SQRT1_2], 1 + (i % 2));
  return { mass, near, far, bark, plain, pictures };
}

test('MS01 a ray meets each instance where it stands, and names it', () => {
  const scene = new w.Scene3D(),
    { mass } = row();
  mass.setPosition(10, 0, 0).setScale(2);
  scene.addChild(mass);
  const ray = new w.Raycaster3D().set([10.2, 0.3, 5], [0, 0, -1]),
    hits = ray.intersect(scene, { firstHitOnly: true });
  assert.equal(hits.length, 40);
  assert.deepEqual([hits[0].instanceId, hits[1].instanceId], [39, 38]);
  // Five times two away from the node, half of the box nearer, and the ray starts five before the node.
  assert.ok(Math.abs(hits[0].distance - (5 + 10 - 1)) < 1e-4, `${hits[0].distance}`);
  assert.ok(Math.abs(hits[1].distance - (5 + 20 - 2)) < 1e-4, `${hits[1].distance}`);
  assert.equal(hits[0].object, mass);
  mass.setVisible(39, false);
  assert.equal(ray.intersect(scene, { firstHitOnly: true })[0].instanceId, 38);
  assert.equal(new w.Raycaster3D().set([20, 0, 5], [0, 0, -1]).intersect(scene).length, 0);
  mass.pickable = false;
  assert.equal(ray.intersect(scene).length, 0);
});

test('MS02 disposing a scene releases every level and the impostor, and leaves what is used elsewhere', () => {
  const scene = new w.Scene3D(),
    root = new w.Object3D(),
    { mass, near, far, bark, plain, pictures } = row();
  root.addChild(mass);
  scene.addChild(root);
  scene.addChild(new w.Mesh3D(far, plain));
  const disposed = w.disposeSubtree3D(root);
  assert.ok(near.isDisposed && bark.isDisposed && bark.map.isDisposed);
  assert.ok(pictures.geometry.isDisposed && pictures.material.isDisposed);
  assert.ok(pictures.color.isDisposed && pictures.normalDepth.isDisposed);
  assert.ok(pictures.isDisposed);
  assert.ok(!far.isDisposed && !plain.isDisposed);
  assert.equal(disposed.geometries.length, 2);
});

test('MS02b shared impostors stay live and notify once when their last owned resources go', () => {
  const { mass, pictures } = row(),
    scene = new w.Scene3D(),
    other = mass.clone();
  scene.addChild(mass);
  scene.addChild(other);
  let calls = 0;
  pictures.onDispose(() => {
    calls++;
  });
  w.disposeSubtree3D(mass);
  for (const part of [pictures, pictures.geometry, pictures.material, pictures.color, pictures.normalDepth])
    assert.equal(part.isDisposed, false);
  w.disposeSubtree3D(other, { keep: [pictures.color] });
  assert.ok(!pictures.isDisposed && !pictures.color.isDisposed);
  assert.ok(pictures.material.isDisposed && pictures.normalDepth.isDisposed && pictures.geometry.isDisposed);
  assert.equal(calls, 0);
  w.disposeSubtree3D(other);
  assert.ok(pictures.color.isDisposed && pictures.isDisposed);
  assert.equal(calls, 1);
  w.disposeSubtree3D(other);
  pictures.dispose();
  assert.equal(calls, 1);
});

test('MS03 a saved scene and a .glb name the mass they leave out', () => {
  const scene = new w.Scene3D(),
    { mass } = row();
  scene.addChild(mass);
  scene.addChild(new w.Mesh3D(w.createBoxGeometry3D({}), w.createStandardMaterial3D({})));
  const saved = w.serializeScene3D(scene);
  assert.deepEqual(saved.skipped, ['row']);
  assert.equal(saved.nodes.filter(node => node.type === 'mesh').length, 1);
  const lost = [];
  w.exportGlb3D(scene, { onLoss: loss => lost.push(loss.message ?? String(loss)) });
  assert.ok(
    lost.some(message => /row/.test(message) && /level of detail/.test(message)),
    `${lost}`
  );
});

test('MS04 collision and navigation built from a scene do not take the model of a mass for a thing at its origin', () => {
  const scene = new w.Scene3D(),
    { mass } = row(),
    ground = new w.Mesh3D(w.createPlaneGeometry3D({ width: 20, height: 20 }), w.createStandardMaterial3D({}));
  ground.setRotation(-Math.PI / 2, 0, 0);
  scene.addChild(ground);
  scene.addChild(mass);
  const { bounds } = w.createMeshShape3D(scene);
  assert.ok(Math.abs(bounds[4]) < 1e-3, `something stands ${bounds[4]} high`);
  const tiles = w.createTiledNavMesh3D();
  assert.equal(tiles.addObject(scene).length, 1);
});

test('MS05 a copy holds the same instances and goes its own way', () => {
  const { mass } = row(),
    copy = mass.clone();
  assert.equal(copy.capacity, 40);
  assert.deepEqual([...copy.worldBoundingSphere], [...mass.worldBoundingSphere]);
  mass.setInstance(3, [0, 0, 900]);
  assert.ok(mass.worldBoundingSphere[3] > 400 && copy.worldBoundingSphere[3] < 120);
});

test('MS06 plain instanced meshes stand in for a mass, each where it is, at the level it has', () => {
  const { mass, near, far, bark } = row();
  mass.fade = 0;
  mass.setInstance(0, [0.5, 0, -30], [0, 0, 0, 1], 0.5, [0.25, 1, 0.5]);
  const camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 1000 });
  camera.updateWorldMatrix();
  camera.updateViewMatrices();
  const plain = w.createPlainMass3D(mass);
  assert.deepEqual(
    plain.meshes.map(({ geometry }) => geometry),
    [near, far]
  );
  assert.equal(plain.meshes[0].material, bark);
  plain.update(camera);
  assert.equal(plain.complete, true);
  const placed = plain.meshes.map(({ instanceMatrices, count }) =>
    Array.from({ length: count }, (_, i) => [...instanceMatrices.subarray(i * 16, i * 16 + 16)])
  );
  assert.ok(placed[0].length > 0 && placed[0].every(m => m[14] >= -20));
  // The coarser model goes on where the pictures would begin.
  assert.ok(placed[1].some(m => m[14] <= -150));
  assert.equal(placed[0].length + placed[1].length, 40);
  const turned = placed[0].find(m => m[14] === -5);
  [0, 0, -1, 0, 1, 0, 1, 0, 0].forEach((value, i) => {
    const at = i + Math.floor(i / 3);
    assert.ok(Math.abs(turned[at] - value) < 1e-3, `${turned}`);
  });
  const own = placed[1].findIndex(m => m[12] === 0.5);
  assert.ok(Math.abs(placed[1][own][0] - 0.5) < 1e-4);
  const tint = plain.meshes[1].instanceColors.subarray(own * 3, own * 3 + 3);
  [0.25, 1, 0.5].forEach((value, i) => assert.ok(Math.abs(tint[i] - value) < 0.01, `${tint}`));

  // A limit keeps the nearest ones.
  const few = w.createPlainMass3D(mass, 10);
  few.update(camera);
  assert.equal(few.complete, false);
  const [, coarse] = few.meshes;
  assert.ok(coarse.count > 5 && coarse.count <= 10);
  for (let i = 0; i < coarse.count; i++) assert.ok(coarse.instanceMatrices[i * 16 + 14] > -90);
  mass.setScale(0);
  few.update(camera);
  assert.deepEqual(
    few.meshes.map(({ count }) => count),
    [0, 0]
  );
  assert.throws(() => w.createPlainMass3D(new w.Mesh3D(near, bark)), { code: 'WORLD3D_INPUT_INVALID' });
  assert.throws(() => w.createPlainMass3D(mass, 0), { code: 'WORLD3D_INPUT_INVALID' });
});

test('MS07 between two levels a stand-in shows one of them, the one that shows more', () => {
  const { mass } = row({ impostor: false });
  mass.fade = 0.5;
  const camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 1000 });
  camera.updateWorldMatrix();
  camera.updateViewMatrices();
  const plain = w.createPlainMass3D(mass);
  plain.update(camera);
  const seen = new Map();
  for (const [level, { count, instanceMatrices }] of plain.meshes.entries())
    for (let i = 0; i < count; i++) {
      const z = instanceMatrices[i * 16 + 14];
      assert.ok(!seen.has(z), `${z} is drawn twice`);
      seen.set(z, level);
    }
  // The last level dithers out toward its end at 60, and goes where half of it is gone.
  assert.deepEqual(
    [...seen.keys()].sort((a, b) => b - a),
    [-5, -10, -15, -20, -25, -30, -35, -40]
  );
  assert.deepEqual([seen.get(-10), seen.get(-40)], [0, 1]);
});
