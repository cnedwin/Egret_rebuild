// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { assembleActor } from '../../examples/open-world/atelier/actor.mjs';
import { makeIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { createActorStream } from '../../examples/open-world/atelier/stream.mjs';

test('a broken portrait releases both complete and partially constructed texture sets', async () => {
  const job = preparePortrait({}, 'play', { prepareBody: true });
  for (const missingLocks of [true, false]) {
    const owned = [];
    class Texture3D extends W.Texture3D {
      constructor(...args) {
        if (!missingLocks && owned.length === 2) throw Error('texture failure');
        super(...args);
        owned.push(this);
      }
    }
    const input = { ...job };
    if (missingLocks) delete input.locks;
    await assert.rejects(assembleActor({ ...W, Texture3D }, input), missingLocks ? TypeError : /texture failure/);
    assert.equal(owned.length, missingLocks ? Object.keys(job.images).length : 2);
    assert.ok(owned.every((texture) => texture.isDisposed));
  }
});

test('an unversioned worker can read a v1 recipe without dropping nonzero v2 controls', async (t) => {
  const legacy = ['width', 'jaw', 'nose', 'spacing', 'mouth', 'cheek', 'eyes'];
  const stream = createActorStream({
    worker: () => ({
      postMessage({ recipe, quality }) {
        const unknown = Object.keys(recipe.face).find((key) => !legacy.includes(key));
        if (unknown) throw TypeError('face field ' + unknown);
        assert.deepEqual(Object.keys(recipe.face), legacy);
        this.onmessage({ data: { job: { recipe, quality } } });
      },
      terminate() {}
    }),
    assemble: (job) => ({ recipe: makeIdentity(job.recipe), dispose() {} })
  });
  t.after(() => stream.dispose());
  for (const input of [{}, { id: 1, face: { eyes: 0.4, jaw: -0.2 }, shape: { height: 1.77 } }]) {
    assert.ok(await stream.load(input, 'play'));
    assert.deepEqual(stream.current.recipe, makeIdentity(input));
  }
  const live = stream.current;
  await assert.rejects(stream.load({ face: { alar: 0.2 } }), /face field/);
  assert.equal(stream.current, live);
});
