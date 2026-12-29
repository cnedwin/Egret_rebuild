// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { measureHitMap } from '../../examples/screen-check/hit-map.mjs';

const rect = (x, y, width, height) => ({ x, y, width, height });
const screen = (width, height) => ({
  canvas: rect(0, 0, width, height),
  safe: rect(0, 0, width, height)
});

test('fractional CSS targets retain precision and the project selects its own minimum', () => {
  const controls = [rect(2, 10, 42.41, 45), rect(51, 10, 44, 44), rect(101, 10, 44, 43.99)];
  const cover = screen(873, 269);
  const read = minimum => measureHitMap(controls, cover, { minimum }).targets;
  assert.deepEqual(
    read().map(t => t.small),
    [true, false, true]
  );
  assert.equal(read()[0].visible.width, 42.41);
  assert.ok(read(48).every(t => t.small));
  assert.ok(read(42).every(t => !t.small));
  for (const bad of [0, -1, NaN, Infinity]) assert.throws(() => read(bad), RangeError);
});

test('visual viewport, scene insets and project HUD margins use one CSS coordinate space', () => {
  const full = screen(411, 757);
  const reserve = { top: 172, bottom: 227 };
  assert.deepEqual(measureHitMap([], full, { reserve }).frame, rect(0, 172, 411, 358));
  const map = measureHitMap(
    [rect(32, 65, 50, 50), rect(350, 650, 55, 60)],
    {
      ...full,
      safe: rect(30, 70, 350, 655)
    },
    { viewport: rect(15, 25, 380, 670), reserve }
  );
  assert.deepEqual(map.safe, rect(30, 70, 350, 625));
  assert.deepEqual(map.frame, rect(30, 242, 350, 226));
  assert.equal(map.targets[0].outsideSafe, true);
  assert.equal(map.targets[0].clipped, false);
  assert.equal(map.targets[1].clipped, true);
  assert.deepEqual(map.targets[1].visible, rect(350, 650, 45, 45));
  assert.equal(measureHitMap([], screen(873, 269), { reserve }).frame, null);
  assert.throws(() => measureHitMap([], full, { reserve: { left: -1 } }), RangeError);
});

test('clipped hits retain their source and blockers, related nodes and touching edges stay separate', () => {
  const raw = [
    { id: 'list', ...rect(0, 0, 150, 100) },
    { id: 'row', ancestors: ['list'], ...rect(5, 0, 90, 25), authored: rect(5, -25, 90, 50) },
    { id: 'button', ancestors: ['list'], ...rect(70, 12, 50, 50), blockedBy: 'glass', coveredBy: ['badge'] },
    { id: 'next', ...rect(150, 0, 50, 50) }
  ];
  const before = structuredClone(raw);
  const { targets } = measureHitMap(raw, screen(1600, 900));
  assert.deepEqual(
    targets.map(t => t.overlaps),
    [[], ['button'], ['row'], []]
  );
  assert.ok(targets[1].clipped && targets[1].small);
  assert.deepEqual(targets[1].authored, raw[1].authored);
  assert.equal(targets[2].blockedBy, 'glass');
  assert.deepEqual(targets[2].coveredBy, ['badge']);
  assert.deepEqual(raw, before);
});
