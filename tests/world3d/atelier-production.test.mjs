// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import {
  atelierRevision,
  castIdentity,
  makeIdentity,
  readIdentity,
  writeIdentity,
  studyIdentity
} from '../../examples/open-world/atelier/identity.mjs';
import { choose, inspect } from '../../examples/open-world/atelier/profile.mjs';
import { withFeature, featureSets } from '../../examples/open-world/atelier/features.mjs';
import { mixExpression, motion } from '../../examples/open-world/atelier/motion.mjs';
import { prepareAtelierBody, createFigure, atelierRig } from '../../examples/open-world/kit/figure.mjs';

test('Named roles keep their stature and facial controls across seeds, silhouettes and save revisions', () => {
  for (let id = 0; id < 4; id++) {
    const family = id < 2 ? 'female' : 'male';
    for (let i = 0; i < 256; i++) {
      const r = choose('柳岸', i, id, family).recipe;
      assert.equal(r.id, id);
      assert.deepEqual(inspect(r.shape, id).bad, []);
      assert.deepEqual(r.face, castIdentity('柳岸', i).face);
      assert.equal(writeIdentity(r), writeIdentity(readIdentity(writeIdentity(r))));
    }
    const recipe = studyIdentity(id);
    const pinned = writeIdentity(recipe, { pinRevision: true });
    assert.deepEqual(readIdentity(pinned), recipe);
    assert.throws(() => readIdentity(pinned.replace(atelierRevision, 'future')));
    assert.equal(JSON.parse(writeIdentity(recipe)).version, 1);
    assert.throws(() => choose('柳岸', 8, id, id < 2 ? 'male' : 'female'));
  }
  assert.throws(() => choose('柳岸', 8, 3, 'male', 1.98));
  const edited = makeIdentity({ id: 3, shape: { height: 1.98, lumbar: -0.5 } });
  assert.deepEqual(readIdentity(writeIdentity(edited)), edited);
});

test('Five independent features round-trip in either order and resetting one leaves the others alone', () => {
  for (let id = 0; id < 4; id++) {
    const parts = featureSets(id),
      base = studyIdentity(id);
    assert.deepEqual(
      parts.map((g) => g.key),
      ['nose', 'lips', 'brows', 'ears', 'jaw']
    );
    assert.deepEqual(
      parts.at(-1).dials.map(([k]) => k),
      ['jaw', 'chinWidth', 'chinLength']
    );
    for (let v = 0; v < 1024; v++) {
      let a = base,
        b = base;
      for (let j = 0; j < 5; j++) {
        a = withFeature(a, parts[j].key, (v >> (j * 2)) & 3);
        b = withFeature(b, parts[4 - j].key, (v >> ((4 - j) * 2)) & 3);
      }
      const text = writeIdentity(a);
      assert.equal(text, writeIdentity(b));
      assert.equal(writeIdentity(readIdentity(text)), text);
    }
    const face = withFeature(base, 'ears', 1);
    const jaw = withFeature(face, 'jaw', 2);
    assert.equal(JSON.parse(writeIdentity(jaw)).revision, atelierRevision);
    assert.equal(writeIdentity(withFeature(jaw, 'jaw', 0)), writeIdentity(face));
    assert.throws(() => withFeature(face, 'unknown', 1));
  }
});

test('A body prepared with a nonzero back adjustment cannot impersonate the default shape', () => {
  for (const input of [-1, 0, 1]) {
    const prepared = prepareAtelierBody({ lumbar: input });
    for (const lumbar of [-1, 0, 1]) {
      const create = () => createFigure(W, { cloth: {} }, { ...atelierRig, shape: { lumbar }, prepared });
      if (input !== lumbar) assert.throws(create, /Mismatched prepared figure/);
      else W.disposeSubtree3D(create().object);
    }
  }
});

test('Speech shapes the lips without erasing the smile, independent gaze and eyelids', () => {
  const expression = { blink: 1, brow: 0.5, smile: 0.8 },
    speech = { jaw: 0.9, round: 0.7, smile: 0.02 };
  const a = mixExpression(motion(1, 0), { expression, speech, gaze: [100, -20] });
  assert.equal(a.blink, 1);
  assert.equal(a.brow, 0);
  assert.equal(a.jaw, 0.9);
  assert.ok(a.smile > speech.smile && a.smile < expression.smile);
  assert.deepEqual([a.eyesX, a.eyesY], [3, -2]);
  const rest = mixExpression(motion(1, 0), { expression, speech, speechWeight: 0 });
  assert.equal(rest.smile, 0.8);
  assert.equal(rest.jaw, 0);
  const half = mixExpression(motion(1, 0), { expression, speech, speechWeight: 0.5 });
  assert.equal(half.jaw, 0.45);
  assert.equal(mixExpression(motion(1, 0), {}, 1).blink, 1);
  assert.equal(mixExpression(motion(1, 0), { expression: { blink: 0, smile: 1 } }).blink, 0);
});
