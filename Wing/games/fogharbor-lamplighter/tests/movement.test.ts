import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { launch, tick } from './fixtures.ts';

test('walk distance follows physical motion, walls stop it, and a post blocks the direct route', () => {
  const r = launch();
  r.x = -200; r.y = 100;
  for (let n = 0; n < 70; n++) step(tick, { x: -1, y: 0 });
  assert.ok(Math.abs(r.x - (-217)) < 0.01);
  assert.ok(Math.abs(r.distanceWalked - 17) < 0.01);
  assert.equal(r.facing, -1);
  r.x = 549; r.y = 0;
  for (let n = 0; n < 20; n++) step(tick, { x: 1, y: 0 });
  assert.equal(r.x, 550);
  const old = r.distanceWalked;
  step(tick, { x: 1, y: 0 });
  assert.equal(r.distanceWalked, old);
});
