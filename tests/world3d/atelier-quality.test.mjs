// SPDX-License-Identifier: Apache-2.0
// Compare the two levels on the same authored identity, without relying on screen scale.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { preparePortrait, buffers } from '../../examples/open-world/atelier/prepare.mjs';
import { assembleActor } from '../../examples/open-world/atelier/actor.mjs';
import { createActorStream } from '../../examples/open-world/atelier/stream.mjs';
import { makeIdentity } from '../../examples/open-world/atelier/identity.mjs';

test('lighter surfaces, stable morph layouts and anchored hair', async () => {
  const a = preparePortrait({ id: 0 }),
    b = preparePortrait({ id: 0 }, 'play');
  const sum = x => buffers(x).reduce((v, buf) => v + buf.byteLength, 0);
  assert.ok(sum(b) < sum(a) * 0.6);
  for (const part of ['collar', 'locks', 'face', 'ornaments']) {
    assert.ok(b[part].info.triangles < a[part].info.triangles);
    for (const { data, targets } of b[part].meshes) {
      assert.ok(data.indices.every(i => i < data.positions.length / 3));
      for (const v of [data.normals, data.uvs, ...targets.flatMap(t => [t.position, t.normal])])
        assert.ok(v.every(Number.isFinite));
      for (const t of targets) assert.equal(t.position.length, data.positions.length);
    }
  }
  const actor = await assembleActor(W, b);
  try {
    const root = actor.head.hair;
    const locks = root.children.filter(m => m.skeleton);
    assert.ok(locks.length);
    actor.options.wind = 1;
    for (let i = 0; i < 60; i++) actor.update(1 / 60);
    assert.deepEqual([...root.quaternion], [0, 0, 0, 1]);
    let fixed = 0,
      loose = 0;
    for (const lock of locks) {
      const w = lock.geometry.getAttribute('weights').data;
      const p = lock.geometry.getAttribute('position').data;
      for (let i = 0; i < p.length / 3; i++) {
        if (p[3 * i + 1] >= -72) {
          assert.equal(w[4 * i + 1], 0);
          fixed++;
        }
        if (w[4 * i + 1] > 0.1) loose++;
      }
    }
    assert.ok(fixed > 0 && loose > 0);
    const fault = actor.head.poses[0].mesh.material;
    fault.onDispose(() => {
      throw Error('bad listener');
    });
    assert.throws(() => actor.dispose(), /bad listener/);
    assert.ok(Object.values(actor.head.images).every(t => t.isDisposed));
    actor.object.traverse(m => {
      if (m.geometry) assert.ok(m.geometry.isDisposed);
    });
  } finally {
    actor.dispose();
  }
});

test('do not publish a wrong identity or level, and keep the replacement on release errors', async () => {
  let wrong;
  const stream = createActorStream({
    produce(recipe, quality) {
      return { recipe: wrong === 1 ? makeIdentity({ id: 2 }) : recipe, quality: wrong === 2 ? 'play' : quality };
    },
    assemble: job => ({
      id: job.recipe.id,
      dispose() {
        throw Error('listener');
      }
    })
  });
  await stream.load({ id: 0 });
  for (wrong of [1, 2]) {
    await assert.rejects(stream.load({ id: 1 }), /Mismatched/);
    assert.equal(stream.current.id, 0);
  }
  wrong = 0;
  assert.equal(await stream.load({ id: 3 }), true);
  assert.equal(stream.current.id, 3);
  assert.equal(stream.lastReleaseError.message, 'listener');
  stream.dispose();
});
