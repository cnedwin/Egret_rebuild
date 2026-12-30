// SPDX-License-Identifier: Apache-2.0
// Use the actual generated crown, chin and garment sections. Measuring a
// slider value would miss a shifted anchor, the hair bun or a floating belt.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { studyIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { assembleActor } from '../../examples/open-world/atelier/actor.mjs';

function skull(job) {
  const skin = job.face.meshes.find(m => m.m.tag === 'skin').data.positions;
  let top = -Infinity,
    tip = Infinity;
  for (let k = 0; k < skin.length; k += 3) {
    top = Math.max(top, skin[k + 1]);
    // The same continuous mesh extends through the neck and under the collar.
    if (skin[k + 1] > -135 && Math.abs(skin[k]) < 19 && skin[k + 2] > 57) tip = Math.min(tip, skin[k + 1]);
  }
  assert.ok(Number.isFinite(top - tip));
  return top - tip;
}

function width(job, depth) {
  // Cut a true section through triangle edges. Discrete rings need not land
  // on the plane, and the densest material may be armour instead of cloth.
  let x = 0;
  for (const {
    data: { positions: v, indices }
  } of job.collar.meshes) {
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i] * 3,
        b = indices[i % 3 === 2 ? i - 2 : i + 1] * 3;
      const y = v[a + 1] + depth,
        z = v[b + 1] + depth;
      if (y > 0 === z > 0) continue;
      const t = y / (y - z);
      x = Math.max(x, Math.abs(v[a] + t * (v[b] - v[a])));
    }
  }
  assert.ok(x > 0);
  return x;
}

test('all four studies keep the same skull under changes of dress, and the sash sits below a tapered rib cage', async () => {
  for (let id = 0; id < 4; id++) {
    const recipe = studyIdentity(id);
    const job = preparePortrait(recipe, 'play');
    const span = skull(job);
    const a = await assembleActor(W, job);
    try {
      const { pivot } = a.head;
      const s = Array.from(pivot.scale);
      assert.ok(s[0] === s[1] && s[1] === s[2]);
      const heads = recipe.shape.height / (span * s[1]);
      const min = id < 2 ? 7.5 : 7.75;
      assert.ok(heads >= min && heads <= min + 0.25, id + ' has ' + heads + ' heads');
      const { shoulderY, hipY } = a.figure.measurements;
      const distance = t => 1000 * (recipe.shape.height - 0.116 - hipY - t * (shoulderY - hipY));
      const ribs = width(job, distance(0.73)),
        waist = width(job, distance(0.32));
      assert.ok(ribs > 1.12 * waist && ribs < 1.42 * waist, id + ' rib/waist ' + ribs + '/' + waist);
      const anchor = Array.from(pivot.getWorldPosition());
      for (const enabled of [false, true, false]) {
        a.ornaments(enabled);
        await a.outfit(enabled);
        assert.deepEqual(Array.from(pivot.scale), s);
        assert.deepEqual(Array.from(pivot.getWorldPosition()), anchor);
        assert.equal(skull(job), span);
      }
    } finally {
      a.dispose();
    }
  }
});
