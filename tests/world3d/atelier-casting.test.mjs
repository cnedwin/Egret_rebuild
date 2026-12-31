// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import {
  castFromStudy,
  castIdentity,
  faceControls,
  readIdentity,
  studyIdentity,
  writeIdentity
} from '../../examples/open-world/atelier/identity.mjs';
import { choose } from '../../examples/open-world/atelier/profile.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { assembleActor } from '../../examples/open-world/atelier/actor.mjs';
import { prepareActorTextures } from '../../examples/open-world/atelier/roster.mjs';

test('casting variations are opt-in, preserve the selected study and persist coordinates', () => {
  const seed = '柳岸';
  const original = [],
    faces = [];
  const options = { faceVersion: 2 };
  const coverage = new Map(faceControls.map(k => [k, new Set()]));
  for (let i = 0; i < 256; i++) {
    const id = i % 4,
      family = id < 2 ? 'female' : 'male';
    const legacy = [castIdentity(seed, i), castFromStudy(seed, i, id), choose(seed, i, id, family).recipe];
    original.push(...legacy.map(x => writeIdentity(x)));
    const fresh = [
      castIdentity(seed, i, options),
      castFromStudy(seed, i, id, {}, options),
      choose(seed, i, id, family, undefined, options).recipe
    ];
    for (let j = 0; j < 3; j++) {
      assert.equal(fresh[j].id, legacy[j].id);
      assert.deepEqual(fresh[j].shape, legacy[j].shape);
      assert.deepEqual(readIdentity(writeIdentity(legacy[j])), legacy[j]);
      assert.deepEqual(readIdentity(writeIdentity(fresh[j])), fresh[j]);
    }
    assert.deepEqual(fresh[1].face, fresh[2].face);
    for (const [k, set] of coverage) {
      assert.ok(Math.abs(fresh[1].face[k]) <= 0.95);
      set.add(fresh[1].face[k]);
    }
    faces.push(writeIdentity(fresh[1]));
    assert.equal(JSON.parse(faces[i]).version, 2);
  }
  for (const [k, values] of coverage) assert.ok(values.size > 10, k);
  const digest = rows => createHash('sha256').update(rows.join('\n')).digest('hex');
  // 768 recipes serialized by the preceding release of the atelier.
  assert.equal(digest(original), '9eb903c8340b9e3e32ba319115efc1220207fbc0f64cab574e9cbd9a05d2673f');
  assert.equal(digest(faces), '2e57b661f3654514de58e3bfa80ba9c8323126a6688d98e5a47c487ca32aeb7e');
  for (let i = faces.length - 1; i >= 0; i--)
    assert.equal(writeIdentity(castFromStudy(seed, i, i % 4, {}, options)), faces[i]);
  assert.deepEqual(castIdentity(seed, 12, { faceVersion: 1 }), castIdentity(seed, 12));
  for (const bad of [{ faceVersion: 3 }, { faceVersion: null }, { version: 2 }, null])
    assert.throws(() => castIdentity(seed, 42, bad));
  assert.equal(castFromStudy(seed, 11, 3, { height: 1.84 }, options).shape.height, 1.84);
});

test('staging follows the worn layer or an explicit upcoming change without changing the actor', async () => {
  const job = preparePortrait(studyIdentity(0), 'play', { prepareBody: true, prepareOutfit: true });
  const actor = await assembleActor(W, job);
  const seen = new Set();
  const renderer = {
    render(scene, camera, target) {
      const map = scene.children.find(n => n.kind === 'mesh').material.map;
      assert.ok(!map.isDisposed && !seen.has(map));
      seen.add(map);
      assert.equal(target.width, 8);
    }
  };
  const granted = () => true;
  const stage = (clothing, grant = granted) => {
    seen.clear();
    return prepareActorTextures(W, renderer, actor, () => false, grant, 2, clothing);
  };
  try {
    assert.ok(await actor.outfit(true));
    actor.object.visible = false;
    const get = part => actor.dress.get(part);
    const a = get('atelierRobe').material.map;
    const b = get('overcoat').material.map;
    assert.notEqual(a, b);
    for (const on of [true, false, true]) {
      actor.ornaments(on);
      assert.ok(await stage());
      assert.equal(seen.has(a), on);
      assert.equal(seen.has(b), !on);
      assert.equal(seen.size, new Set(Object.values(actor.head.images)).size + 1);
      assert.ok(await stage('both'));
      assert.ok(seen.has(a) && seen.has(b));
      assert.ok(await stage(on ? 'overcoat' : 'atelierRobe'));
      assert.equal(seen.has(a), !on);
      assert.equal(seen.has(b), on);
      assert.equal(get('atelierRobe').visible, on);
    }
    assert.equal(
      await stage('visible', () => {
        actor.ornaments(false);
        return true;
      }),
      false
    );
    assert.equal(seen.size, 0);
    assert.ok(await stage());
    assert.ok(seen.has(b) && !seen.has(a));
    get('overcoat').parent.visible = false;
    assert.ok(await stage());
    assert.ok(!seen.has(b) && !seen.has(a));
    get('overcoat').parent.visible = true;
    assert.equal(await stage('both', async () => actor.outfit(false)), false);
    assert.ok(a.isDisposed && b.isDisposed);
    assert.ok(await stage());
    assert.ok(!seen.has(a) && !seen.has(b));
    for (const slot of ['atelierRobe', 'overcoat', 'both']) {
      assert.equal(await stage(slot), false);
      assert.equal(seen.size, 0);
    }
    await assert.rejects(stage('missing'), /clothing/);
  } finally {
    actor.dispose();
  }
});
