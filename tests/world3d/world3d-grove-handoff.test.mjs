// SPDX-License-Identifier: Apache-2.0
// A small deterministic grove through the public CPU and web entries. No game
// assets, renderer, display, browser, system clock or persistent storage.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GroveTerrainUnavailable3D,
  Raycaster3D,
  Scene3D,
  createBoxGeometry3D,
  createGroveInstances3D,
  createGrovePlan3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { createRegionHandoff3D as webgl } from '@egret/engine/webgl2/world3d';
import { createRegionHandoff3D as webgpu } from '@egret/engine/webgpu/world3d';

for (const [host, handoff] of [
  ['WebGL2', webgl],
  ['WebGPU', webgpu]
]) {
  test('a grove keeps its last usable model and stable picking through a region replacement via ' + host, async () => {
    let available = true;
    const plan = createGrovePlan3D({
      seed: 161,
      version: 'v1',
      layer: 'wood',
      cellCm: 400,
      species: [{ kind: 'tree', weight: 1, spacingCm: 150, ages: [{ age: 15, weight: 1 }] }],
      sample: () => (available ? { heightCm: 125, density: 1000 } : undefined)
    });
    const [point, neighbor] = plan.tile(-1, -1, 16);
    assert(point && neighbor);
    const selected = plan.query(point.x / 100, point.z / 100, 0);
    assert.deepEqual(selected, [point]);

    const scene = new Scene3D(),
      material = createStandardMaterial3D();
    const geometry = createBoxGeometry3D({ width: 0.5, height: 2, depth: 0.5 });
    const models = new Map([['tree', { levels: [{ geometry, material }] }]]);
    const removed = new Set(),
      detached = [],
      problems = [];
    const region = { id: 'west', x: -8, z: -8 };
    const stream = handoff({
      now: () => 0,
      radius: 32,
      prepare: async () => plan.tile(-1, -1, 16),
      attach(id, points, previous) {
        assert.equal(id, region.id);
        if (previous) assert.equal(previous.root.parent, scene);
        const group = createGroveInstances3D({ points, models, visible: p => !removed.has(p.id) });
        scene.addChild(group.root);
        return group;
      },
      detach(id, group) {
        assert.equal(id, region.id);
        group.root.removeFromParent();
        detached.push(group);
      },
      onError(id, cause) {
        problems.push(cause);
      }
    });

    function pick(group, p) {
      const ray = new Raycaster3D().set([p.x / 100, p.y / 100 + 4, p.z / 100], [0, -1, 0]);
      const [hit] = ray.intersect(scene, { firstHitOnly: true });
      return hit && group.idAt(hit.object, hit.instanceId);
    }

    async function publish() {
      for (let i = 0; i < 5; i++) {
        stream.pump({ maxStarts: 1, maxCommits: 1, budgetMs: 3 });
        await new Promise(resolve => setImmediate(resolve));
      }
      return stream.get(region.id);
    }

    try {
      stream.focus([region], { x: -8, z: -8 });
      const first = await publish();
      assert(first);
      assert.equal(pick(first, point), point.id);
      assert.equal(pick(first, neighbor), neighbor.id);
      available = false;
      stream.invalidate(region.id);
      assert.equal(await publish(), first);
      assert.equal(pick(first, point), point.id);
      assert.equal(problems.length, 1);
      assert(problems[0] instanceof GroveTerrainUnavailable3D);
      assert.equal(detached.length, 0);

      available = true;
      removed.add(point.id);
      stream.invalidate(region.id);
      const next = await publish();
      assert(next && next !== first);
      assert.equal(scene.children.length, 1);
      assert.equal(detached.length, 1);
      assert.equal(detached[0], first);
      assert.equal(pick(next, point), undefined);
      assert.equal(pick(next, neighbor), neighbor.id);
      removed.delete(point.id);
      next.setVisible(point.id, true);
      assert.equal(pick(next, point), point.id);

      stream.focus([], { x: 128, z: 128 });
      await publish();
      assert.equal(scene.children.length, 0);
      assert.equal(detached.length, 2);
      assert.equal(detached[1], next);
      assert.deepEqual(plan.at(point.id), point);
      assert.equal(problems.length, 1);
    } finally {
      stream.dispose();
      geometry.dispose();
      material.dispose();
    }
  });
}
