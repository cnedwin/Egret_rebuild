// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecipeHistory, retainParts } from '../../examples/open-world/atelier/history.mjs';
import { featureSets, withFeature } from '../../examples/open-world/atelier/features.mjs';
import {
  makeIdentity,
  studyIdentity,
  writeIdentity,
  readIdentity
} from '../../examples/open-world/atelier/identity.mjs';
import { choose } from '../../examples/open-world/atelier/profile.mjs';

const initial = studyIdentity(1);
const jaw = makeIdentity(withFeature(initial, 'jaw', 2));
const brows = makeIdentity(withFeature(jaw, 'brows', 1));

test('one accepted change is one step, with no entry for a reload or a quality change', async () => {
  const history = createRecipeHistory(initial, () => true);
  await history.change(initial, 'hero');
  assert.equal(history.previous, undefined);
  await history.change(jaw, 'hero');
  const saved = writeIdentity(history.current);
  await history.change(readIdentity(saved), 'play');
  assert.deepEqual(history.previous, initial);
  await history.change(history.previous, 'play', -1);
  assert.deepEqual(history.current, initial);
  assert.equal(history.previous, undefined);
  await history.change(initial, 'hero');
  assert.deepEqual(history.next, jaw);
  await history.change(history.next, 'hero', 1);
  assert.equal(writeIdentity(history.current), saved);
  assert.equal(history.next, undefined);
  await history.change(history.previous, 'hero', -1);
  await history.change(brows, 'hero');
  assert.equal(history.next, undefined);
  assert.deepEqual(history.previous, initial);
});

test('stale completion, rejection and cancellation do not alter committed controls', async () => {
  const requests = [];
  const history = createRecipeHistory(initial, () => {
    const job = Promise.withResolvers();
    requests.push(job);
    return job.promise;
  });
  const first = history.change(jaw);
  assert.equal(history.busy, true);
  assert.deepEqual(history.current, initial);
  assert.deepEqual(history.source, jaw);
  const second = history.change(brows);
  const latest = history.change(studyIdentity(3));
  requests[1].resolve(true);
  assert.equal(await second, false);
  assert.equal(history.busy, true);
  requests[2].resolve(true);
  assert.equal(await latest, true);
  requests[0].reject(Error('late'));
  assert.equal(await first, false);
  assert.deepEqual(history.previous, initial);
  assert.deepEqual(history.current, studyIdentity(3));
  const undo = history.change(history.previous, 'hero', -1);
  requests[3].resolve(false);
  assert.equal(await undo, false);
  const failed = history.change(jaw);
  requests[4].reject(Error('load failed'));
  await assert.rejects(failed, /load failed/);
  await assert.rejects(history.change({ face: { jaw: 2 } }), RangeError);
  assert.equal(requests.length, 5);
  assert.equal(history.busy, false);
  assert.deepEqual(history.source, studyIdentity(3));
  assert.deepEqual(history.previous, initial);
  assert.equal(history.next, undefined);
});

test('locks preserve all preset coordinates, including the hidden ones, through generation and save', () => {
  for (let id = 0; id < 4; id++) {
    const groups = featureSets(id);
    assert.deepEqual(
      groups.map((g) => g.key),
      ['nose', 'lips', 'brows', 'ears', 'jaw']
    );
    assert.deepEqual(
      groups.at(-1).dials.map(([key]) => key),
      ['jaw', 'chinWidth', 'chinLength']
    );
    let edited = studyIdentity(id);
    for (const group of groups) edited = withFeature(edited, group.key, 2);
    edited.face.chinLength = -0.91;
    const draw = choose('willow', 0, id, id < 2 ? 'female' : 'male').recipe;
    assert.deepEqual(retainParts(edited, draw, new Set()), draw);
    const locked = new Set(['jaw', 'ears', 'lips']);
    const mixed = retainParts(edited, draw, locked);
    const restored = readIdentity(writeIdentity(mixed));
    assert.deepEqual(restored, mixed);
    assert.deepEqual(restored.shape, draw.shape);
    for (const group of groups) {
      const expected = locked.has(group.key) ? edited : draw;
      for (const key of Object.keys(group.presets[0].values)) assert.equal(restored.face[key], expected.face[key], key);
    }
  }
});

test('history keeps the last fifty edits and no generated geometry', async () => {
  const history = createRecipeHistory(initial, () => true);
  for (let i = 1; i <= 57; i++) await history.change({ ...initial, face: { chinLength: i / 100 } });
  for (let i = 0; i < 50; i++) {
    assert.ok(history.previous);
    await history.change(history.previous, 'hero', -1);
  }
  assert.equal(history.previous, undefined);
  assert.equal(history.current.face.chinLength, 0.07);
  assert.equal(Object.isFrozen(history.current.face), true);
  assert.deepEqual(Object.keys(history.current), ['version', 'id', 'face', 'shape']);
});
