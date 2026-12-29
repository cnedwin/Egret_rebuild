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
  assert.ok(!far.isDisposed && !plain.isDisposed);
  assert.equal(disposed.geometries.length, 2);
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
