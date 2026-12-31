// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { assembleActor, createDistantActor } from '../../examples/open-world/atelier/actor.mjs';
import { makeIdentity, studyIdentity, writeIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { choose, inspect, skullSpan } from '../../examples/open-world/atelier/profile.mjs';
import { comparisonReady, frameActor } from '../../examples/open-world/atelier/studio.mjs';

test('the tallest automatic draw fits the real skull at both detail levels', async () => {
  const { recipe } = choose('柳岸', 255, 3, 'male');
  assert.ok(recipe.shape.height > 1.93);
  for (const quality of ['play', 'hero']) {
    const actor = await assembleActor(W, preparePortrait(recipe, quality));
    try {
      const span = skullSpan(actor);
      const heads = recipe.shape.height / (span * actor.head.pivot.scale[1]);
      assert.ok(heads >= 7.75 && heads <= 8, String(heads));
      const report = inspect(recipe.shape, recipe.id, span);
      assert.deepEqual(report.bad, []);
      assert.ok(Math.abs(report.checks.heads - heads) < 1e-5);
      assert.ok(inspect({ ...recipe.shape, height: 1.9515 }, recipe.id, span).bad.includes('heads'));
    } finally {
      actor.dispose();
    }
  }
});

test('a custom chin is measured without rewriting the edit, and comparison waits for the pose', async () => {
  const recipe = makeIdentity({ ...studyIdentity(0), face: { chinLength: 1 } });
  const text = writeIdentity(recipe);
  const actor = await assembleActor(W, preparePortrait(recipe, 'play'));
  try {
    const span = skullSpan(actor);
    assert.ok(inspect(recipe.shape, recipe.id, span).bad.includes('heads'));
    assert.equal(writeIdentity(actor.recipe), text);
    actor.update(1.2);
    actor.actions.set('meditate', 0.54);
    actor.update(0.23);
    assert.equal(comparisonReady(actor), false);
    actor.update(0.32);
    assert.equal(comparisonReady(actor), true);
    assert.equal(skullSpan(actor), span);
  } finally {
    actor.dispose();
  }
});

test('an upright distant actor stays in frame after a ground action without resetting the selection', () => {
  const actor = createDistantActor(W, studyIdentity(0));
  try {
    actor.update(0);
    const settings = { view: 'body', zoom: 1, action: 'idle' };
    const normal = frameActor(actor, settings, 16 / 9);
    for (const action of ['meditate', 'crawl']) {
      settings.action = action;
      const frame = frameActor(actor, settings, 16 / 9);
      assert.deepEqual(frame, normal);
      assert.equal(settings.action, action);
      const half = frame.distance * Math.tan((8.5 * Math.PI) / 180);
      assert.ok(frame.focus[1] + half > actor.recipe.shape.height);
      assert.ok(frame.focus[1] - half < 0);
    }
  } finally {
    actor.dispose();
  }
});
