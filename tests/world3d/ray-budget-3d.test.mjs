// SPDX-License-Identifier: Apache-2.0
// Exercise the public CPU policy with measured costs supplied explicitly. No clock or graphics device is involved.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRayBudget3D, World3DError } from '@egret/engine/world3d';

const high = { available: true, dedicatedMiB: 12288 };
const profile = policy => [policy.tier, policy.samples, policy.width, policy.reason];
const invalid = e => e instanceof World3DError && e.code === 'WORLD3D_INPUT_INVALID';

function unchanged(policy, n, cost) {
  const start = profile(policy);
  for (let i = 0; i < n; i++) assert.equal(policy.record(cost), false);
  assert.deepEqual(profile(policy), start);
}

test('availability, dedicated memory and an optional ceiling bound the initial workload', () => {
  for (const [options, expected] of [
    [{ available: false, dedicatedMiB: 24576 }, ['raster', 0, 0, 'unavailable']],
    [{ available: true }, ['low', 4, 256, 'unknown-memory']],
    [{ available: true, dedicatedMiB: 0 }, ['low', 4, 256, 'unknown-memory']],
    [{ available: true, dedicatedMiB: 8191.75, maxTier: 'high' }, ['low', 4, 256, 'memory']],
    [{ available: true, dedicatedMiB: 8192 }, ['medium', 8, 384, 'memory']],
    [{ available: true, dedicatedMiB: 12287 }, ['medium', 8, 384, 'memory']],
    [high, ['high', 16, 512, 'memory']],
    [{ ...high, maxTier: 'medium' }, ['medium', 8, 384, 'max-tier']],
    [{ ...high, maxTier: 'low' }, ['low', 4, 256, 'max-tier']],
    [{ ...high, maxTier: 'raster' }, ['raster', 0, 0, 'max-tier']]
  ]) {
    const budget = createRayBudget3D(options);
    assert.deepEqual(profile(budget), expected);
    assert.ok(Object.isFrozen(budget));
    unchanged(budget, 180, 0);
  }
});

test('the 57th of 60 costs must strictly exceed 3 ms in two consecutive independent windows', () => {
  const budget = createRayBudget3D(high);
  // A single spike and exactly three spikes leave P95 at the budget.
  unchanged(budget, 1, 999);
  unchanged(budget, 59, 3);
  unchanged(budget, 3, 999);
  unchanged(budget, 57, 3);
  unchanged(budget, 60, 4);
  // A quiet window breaks the streak, even if its last samples spike.
  unchanged(budget, 57, 3);
  unchanged(budget, 3, 999);
  unchanged(budget, 4, 3.001);
  unchanged(budget, 56, 1);
  unchanged(budget, 56, 3);
  unchanged(budget, 3, 3.001);
  assert.equal(budget.record(3.001), true);
  assert.deepEqual(profile(budget), ['medium', 8, 384, 'budget']);
});

test('a sustained overrun lowers one tier at a time, resets history and never oscillates', () => {
  const options = { ...high, budgetMs: 0.5 };
  const budget = createRayBudget3D(options);
  options.budgetMs = 100;
  for (const expected of [
    ['medium', 8, 384],
    ['low', 4, 256],
    ['raster', 0, 0]
  ]) {
    unchanged(budget, 119, 0.6);
    assert.equal(budget.record(0.6), true);
    assert.deepEqual(profile(budget), [...expected, 'budget']);
    unchanged(budget, 300, 0);
  }
  unchanged(budget, 300, 1e6);
  budget.fail();
  assert.deepEqual(profile(budget), ['raster', 0, 0, 'budget']);
});

test('a tracing failure takes effect immediately and stays local to one policy', () => {
  const current = createRayBudget3D(high);
  const other = createRayBudget3D(high);
  unchanged(current, 119, 9);
  current.fail();
  current.fail();
  assert.deepEqual(profile(current), ['raster', 0, 0, 'failed']);
  unchanged(current, 300, 9);
  unchanged(other, 119, 9);
  assert.equal(other.record(9), true);
  assert.equal(other.tier, 'medium');
  const unavailable = createRayBudget3D({ available: false });
  unavailable.fail();
  assert.deepEqual(profile(unavailable), ['raster', 0, 0, 'unavailable']);
});

test('invalid options and costs are rejected without advancing a partial window', () => {
  for (const options of [
    undefined,
    null,
    {},
    { available: 1 },
    { ...high, maxTier: 'ultra' },
    { ...high, maxTier: null },
    { ...high, dedicatedMiB: -1 },
    { ...high, dedicatedMiB: Infinity },
    { ...high, dedicatedMiB: '8192' },
    { ...high, budgetMs: NaN },
    { ...high, budgetMs: 0 },
    { ...high, budgetMs: -1 }
  ])
    assert.throws(() => createRayBudget3D(options), invalid);
  const budget = createRayBudget3D(high);
  unchanged(budget, 119, 9);
  for (const cost of [undefined, null, '1', -1, NaN, Infinity, -Infinity])
    assert.throws(() => budget.record(cost), invalid);
  assert.equal(budget.record(9), true);
  assert.equal(budget.tier, 'medium');
});
