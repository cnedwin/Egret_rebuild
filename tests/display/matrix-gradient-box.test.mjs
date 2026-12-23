// SPDX-License-Identifier: Apache-2.0
// The boxes a matrix makes for a gradient: where the gradient's own square of 1638.4 units goes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix } from '@egret/engine';

const near = (value, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(value - expected) <= tolerance, `${value} is not near ${expected}`);
const nearPoint = (point, x, y) => (near(point.x, x), near(point.y, y));
const HALF = 819.2;

test('a gradient box that is not turned fills its rectangle', () => {
  const box = new Matrix();
  box.createGradientBox(200, 100, 0, 10, 20);
  nearPoint(box.transformPoint(-HALF, -HALF), 10, 20);
  nearPoint(box.transformPoint(HALF, HALF), 210, 120);
});

test('a gradient turned by a quarter runs down the whole height of a box that is no square', () => {
  const box = new Matrix();
  box.createGradientBox(720, 1280, Math.PI / 2, 0, 0);
  nearPoint(box.transformPoint(-HALF, 0), 360, 0);
  nearPoint(box.transformPoint(HALF, 0), 360, 1280);
  // Its other side lies across the width.
  nearPoint(box.transformPoint(0, HALF), 0, 640);
  nearPoint(box.transformPoint(0, -HALF), 720, 640);
});

test('a box is turned before it is scaled and moved', () => {
  for (const [scaleX, scaleY, angle] of [
    [2, 0.5, 0.5],
    [0.4394, 0.78125, Math.PI / 2],
    [-1, 3, 2.4],
    [1, 1, 1]
  ]) {
    const box = new Matrix(),
      steps = new Matrix();
    box.createBox(scaleX, scaleY, angle, 7, -3);
    steps.rotate(angle);
    steps.scale(scaleX, scaleY);
    steps.translate(7, -3);
    for (const key of ['a', 'b', 'c', 'd', 'tx', 'ty']) near(box[key], steps[key]);
  }
});

test('a zero of a box is never a negative one', () => {
  const box = new Matrix();
  box.createBox(1, 1, 0, 0, 0);
  for (const key of ['a', 'b', 'c', 'd', 'tx', 'ty']) assert.ok(!Object.is(box[key], -0), key);
});
