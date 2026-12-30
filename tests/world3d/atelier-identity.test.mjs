// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawing } from '../../examples/open-world/atelier/batch.mjs';
import { hair } from '../../examples/open-world/atelier/hair.mjs';
import {
  castIdentity,
  castFromStudy,
  studyIdentity,
  castKey,
  faceControls,
  makeIdentity,
  readIdentity,
  shapeFace,
  writeIdentity
} from '../../examples/open-world/atelier/identity.mjs';
import { robes } from '../../examples/open-world/atelier/robes.mjs';
import { design, ears, features } from '../../examples/open-world/atelier/sculpt.mjs';

test('A compact identity stores edits, migrates a face-only recipe and round-trips detached values', () => {
  assert.equal(writeIdentity(makeIdentity()), '{"version":1,"id":0}');
  const input = { id: 1, face: { jaw: -0.5, width: 0.23 }, shape: { height: 1.66 } };
  const original = makeIdentity(input);
  input.face.jaw = 1;
  input.shape.height = 2;
  assert.throws(() => {
    original.face.jaw = 0;
  }, TypeError);
  assert.throws(() => {
    original.shape.height = 1.9;
  }, TypeError);
  const encoded = writeIdentity(original);
  assert.equal(encoded, '{"version":1,"id":1,"face":{"width":0.23,"jaw":-0.5},"shape":{"height":1.66}}');
  assert.deepEqual(readIdentity(encoded), original);
  assert.deepEqual(
    readIdentity('{"version":0,"id":3,"face":{"nose":0.25}}'),
    makeIdentity({ id: 3, face: { nose: 0.25 } })
  );
});

test('A cast can be regenerated out of order and keys stay separate from edited appearance', () => {
  const list = Array.from({ length: 128 }, (_, i) => castIdentity('柳岸', i));
  assert.equal(new Set(list.map(writeIdentity)).size, list.length);
  assert.deepEqual(new Set(list.slice(32, 36).map(p => p.id)), new Set([0, 1, 2, 3]));
  assert.equal(
    writeIdentity(list[42]),
    '{"version":1,"id":2,"face":{"width":-0.51,"jaw":-0.73,"nose":-0.2,"spacing":-0.31,"mouth":0.06,"cheek":-0.52,"eyes":-0.65},"shape":{"height":1.8,"shoulders":0.92,"chest":0.89,"hips":0.94,"legs":1.06,"build":1.11}}'
  );
  for (let i = list.length - 1; i >= 0; i--) {
    assert.deepEqual(castIdentity('柳岸', i), readIdentity(writeIdentity(list[i])));
  }
  assert.notDeepEqual(castIdentity('西岸', 42), list[42]);
  assert.notEqual(castKey(3, 7), castKey('3', 7));
  assert.notEqual(castKey('a', 0), castKey('a', 2 ** 32));
  assert.notDeepEqual(castIdentity('a', 0), castIdentity('a', 2 ** 32));
});

test('Unsupported schemas and invalid controls never silently replace a portrait', () => {
  for (const text of [
    'null',
    '[]',
    '{',
    '{}',
    '{"id":3}',
    '{"version":1}',
    '{"version":2,"id":0}',
    '{"version":0,"id":2,"shape":{}}',
    '{"version":1,"id":2,"face":{"__proto__":2}}',
    '{"version":1,"id":0,"camera":{}}',
    '{"version":1,"id":0,"face":{"nose":1e999}}'
  ])
    assert.throws(() => readIdentity(text));
  for (const options of [
    null,
    { id: 4 },
    { id: -1 },
    { id: '0' },
    { id: 0.1 },
    { face: [] },
    { face: null },
    { shape: null },
    { shape: { legs: 0.89 } },
    { shape: { height: NaN } },
    { shape: { heads: 4 } },
    { face: { unknown: 0 } },
    { face: { eyes: undefined } },
    { face: { width: '0.5' } }
  ])
    assert.throws(() => makeIdentity(options));
  for (const key of faceControls) {
    for (const value of [-1.01, 1.01, Infinity, NaN]) assert.throws(() => makeIdentity({ face: { [key]: value } }));
  }
  for (const pair of [
    ['', 1],
    [null, 1],
    [0, -1],
    [0, 1.23],
    [0, Number.MAX_SAFE_INTEGER + 1]
  ]) {
    assert.throws(() => castIdentity(...pair));
  }
});

test('Editing uses the original landmarks, including scalp and ear heights, even after a rejected edit', () => {
  for (const id of [0, 1, 2, 3]) {
    const p = design(id),
      original = design(id);
    const face = { width: -1, jaw: 1, nose: 1, cheek: -1, eyes: 1, mouth: -1, spacing: 1 };
    assert.equal(shapeFace(p, face), p);
    const once = p.ring(-47);
    shapeFace(p, face);
    assert.deepEqual(p.ring(-47), once);
    assert.ok(p.w < original.w && p.ring(-65)[0] > original.ring(-65)[0]);
    assert.ok(p.lip < original.lip && p.eye > original.eye && p.span > original.span);
    assert.ok(p.nose > original.nose && p.cheek < original.cheek);
    assert.throws(() => shapeFace(p, { nose: 3 }));
    assert.deepEqual(p.ring(-47), once);
    for (const y of [p.earY - 24, p.earY, 0, 52, 99]) {
      assert.ok(Math.abs(p.scalp(Math.PI / 2, y)[0] - p.ring(y)[0]) < 1e-10);
    }
    shapeFace(p, {});
    for (const y of [-56, p.earY, 0, 52, 99]) assert.deepEqual(p.ring(y), original.ring(y));
    for (const key in original) if (typeof original[key] === 'number') assert.equal(p[key], original[key]);
  }
});

function generate(p, pose) {
  const g = drawing();
  robes(g, p);
  hair(g, p);
  ears(g, p);
  features(g, p, pose);
  return g.batches;
}

test('Zero controls preserve every vertex and index of the approved head and attachments', () => {
  const baseline = generate(design(0), {});
  const result = generate(shapeFace(design(0), makeIdentity().face), {});
  assert.equal(baseline.size, result.size);
  for (const [key, b] of baseline) {
    const now = result.get(key);
    for (const field of ['pos', 'col', 'idx', 'uv']) assert.deepEqual(now[field], b[field]);
  }
});

test('Each adult portrait generates complete finite surfaces and animation-compatible indices at control extremes', () => {
  for (const id of [0, 1, 2, 3]) {
    const face = Object.fromEntries(faceControls.map((key, i) => [key, (id & 1) ^ (i % 2) ? -1 : 1]));
    const p = shapeFace(design(id), face);
    const rest = generate(p, {});
    const posed = drawing();
    features(posed, p, { blink: 1, smile: 0.72, brow: 1, round: 0.38, jaw: 0.65 });
    for (const b of rest.values()) {
      assert.ok(b.pos.length > 0 && b.pos.length % 3 === 0);
      assert.ok(b.idx.length > 0 && b.idx.length % 3 === 0);
      assert.ok(b.pos.every(Number.isFinite) && b.col.every(Number.isFinite));
      assert.ok(b.idx.every(i => Number.isInteger(i) && i >= 0 && i < b.pos.length / 3));
    }
    for (const [key, b] of posed.batches) {
      const base = rest.get(key);
      assert.ok(b.pos.every(Number.isFinite));
      assert.equal(b.pos.length, base.pos.length);
      assert.deepEqual(b.idx, base.idx);
    }
  }
});

test('a pinned study varies the face without borrowing a different build from the random cast', () => {
  const styles = [1, 0, 2, 1, 3, 2, 0, 3, 1, 2, 0, 3];
  for (const [i, id] of styles.entries()) {
    const actor = castFromStudy(3759, i, id, { height: 1.73 });
    assert.equal(actor.id, id);
    assert.deepEqual(actor.shape, { ...studyIdentity(id).shape, height: 1.73 });
    assert.deepEqual(actor.face, castIdentity(3759, i).face);
    assert.deepEqual(readIdentity(writeIdentity(actor)), actor);
    assert.deepEqual(castFromStudy(42, i, id).shape, studyIdentity(id).shape);
  }
  assert.equal(castFromStudy('court', 5, 3, { shoulders: 0.95 }).shape.shoulders, 0.95);
  assert.throws(() => castFromStudy(1, 2, 9));
  assert.throws(() => castFromStudy(1, 2, 3, { shoulders: NaN }));
});
