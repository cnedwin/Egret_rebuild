// SPDX-License-Identifier: Apache-2.0
// UNIT: which reflection probes a place uses and where it looks in their pictures, imported from the built rendering
// helpers as private geometry unit tests may be, and the text that does the same in the shader. What the shader draws
// needs a graphics card and is not checked here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { IndirectLight3D, ReflectionProbe3D, Scene3D, World3DError } from '@egret/engine/world3d';
import { INDIRECT_LIGHT_WGSL_3D, writeIndirectFrame3D } from '../../packages/engine/dist/web/world3d/probeShader3D.js';
import {
  REFLECTION_PROBE_FLOATS_3D,
  bendReflection3D,
  compareReflectionProbes3D,
  weighReflectionProbes3D
} from '../../packages/engine/dist/rendering/world3d/ReflectionProbe3D.js';
import { lintWgsl } from '../../tools/shader-variants/wgsl-lint.mjs';

const unit = v => v.map(value => value / Math.hypot(...v));
function table(probes) {
  const rows = new Float32Array(probes.length * REFLECTION_PROBE_FLOATS_3D);
  probes.forEach((probe, i) => probe.writeTable(rows, i * REFLECTION_PROBE_FLOATS_3D, i, 1, 1));
  return rows;
}
const weigh = (rows, count, position, normal = [0, 1, 0]) => {
  const weights = new Array(count).fill(0),
    left = weighReflectionProbes3D(weights, rows, count, position, normal);
  return { weights, left };
};
const west = new ReflectionProbe3D({ min: [-4, 0, -2], max: [-0.1, 3, 2] }),
  east = new ReflectionProbe3D({ min: [0.1, 0, -2], max: [4, 3, 2] }),
  yard = new ReflectionProbe3D({ min: [-20, 0, -20], max: [20, 8, 20], fade: 3 });

test('the smallest box around a place is used, and a higher priority comes before it', () => {
  const loud = new ReflectionProbe3D({ min: [-20, 0, -20], max: [20, 9, 20], priority: 1 });
  assert.deepEqual([yard, loud, east, west].sort(compareReflectionProbes3D), [loud, west, east, yard]);
  const rows = table([west, east, yard]);
  assert.deepEqual(weigh(rows, 3, [-2, 1, 0]), { weights: [1, 0, 0], left: 0 });
  assert.deepEqual(weigh(rows, 3, [2, 1, 0]), { weights: [0, 1, 0], left: 0 });
  assert.deepEqual(weigh(rows, 3, [10, 1, 0]), { weights: [0, 0, 1], left: 0 });
  assert.deepEqual(weigh(rows, 3, [60, 1, 0]), { weights: [0, 0, 0], left: 1 });
});

test('weights add up to one and change smoothly from room to room and out of the door', () => {
  const rows = table([west, east, yard]);
  let last,
    blended = 0;
  for (let i = 0; i <= 40000; i++) {
    const x = -4 + (30 * i) / 40000,
      now = weigh(rows, 3, [x, 1, 0.4]),
      all = [...now.weights, now.left];
    assert.ok(Math.abs(all.reduce((sum, value) => sum + value) - 1) < 1e-6);
    if (last) for (let k = 0; k < 4; k++) assert.ok(Math.abs(all[k] - last[k]) < 0.004, `at ${x}`);
    if (all.filter(value => value > 0.05).length > 1) blended++;
    last = all;
  }
  assert.ok(blended > 500, 'two pictures are mixed on the way');
});

test('the outer face of a wall does not mirror the room behind it', () => {
  const rows = table([west]);
  assert.equal(weigh(rows, 1, [-4.2, 1, 0], [-1, 0, 0]).weights[0], 0);
  assert.ok(weigh(rows, 1, [-4, 1, 0], [1, 0, 0]).weights[0] > 0.99);
  // The floor of a doorway belongs to both sides.
  assert.ok(weigh(rows, 1, [-4.1, 0, 0], [0, 1, 0]).weights[0] > 0.8);
});

test('a reflection is looked up where its ray meets the wall, in a turned box too', () => {
  const position = [1, 1.2, 0.6],
    probe = new ReflectionProbe3D({ min: [-3, 0, -2], max: [3, 3, 2], position: [0.5, 1.5, -0.4], yaw: 0.6 }),
    rows = table([probe]),
    out = [0, 0, 0],
    cos = Math.cos(0.6),
    sin = Math.sin(0.6);
  for (const direction of [
    [1, 0.1, 0.2],
    [-0.3, -1, 0.2],
    [0.1, 0.4, -1],
    [0, 1, 0]
  ].map(unit)) {
    bendReflection3D(out, rows, 0, position, direction);
    // Undo the probe's own place: a point on the box's side that the ray passes through.
    const point = out.map((value, a) => value + probe.position[a]),
      way = point.map((value, a) => value - position[a]),
      along = way[0] * direction[0] + way[1] * direction[1] + way[2] * direction[2],
      dx = point[0],
      dz = point[2],
      place = [cos * dx - sin * dz, point[1] - 1.5, sin * dx + cos * dz],
      side = Math.max(Math.abs(place[0]) / 3, Math.abs(place[1]) / 1.5, Math.abs(place[2]) / 2);
    assert.ok(along > 0 && Math.abs(Math.hypot(...way) - along) < 1e-4, `off the ray: ${point}`);
    assert.ok(Math.abs(side - 1) < 1e-4, `on the wall: ${place}`);
  }
});

test('a picture counts only once it was taken, comes in over a few frames and follows the light', () => {
  const light = new IndirectLight3D(),
    scene = new Scene3D(),
    row = 8 * 16;
  light.skyLight = { coefficients: new Float32Array(36).fill(0) };
  light.skyLight.coefficients.set([1, 1, 1]);
  light.reflectionProbes.push(east);
  light.update(scene, [], 0.1);
  assert.equal(light.tables[row + 11], 0);
  assert.equal(light.needsCapture(east), true);
  light.captured(east, 3);
  assert.equal(light.needsCapture(east), false);
  light.update(scene, [], 0.1);
  assert.ok(light.tables[row + 11] > 0 && light.tables[row + 11] < 1);
  for (let i = 0; i < 5; i++) light.update(scene, [], 0.1);
  assert.equal(light.tables[row + 11], 1);
  assert.equal(light.tables[row + 3], 3);
  assert.ok(Math.abs(light.tables[row + 14] - 1) < 1e-6);
  // Evening: the picture was taken in brighter light.
  light.skyLight.coefficients.set([0.25, 0.25, 0.25]);
  light.update(scene, [], 0.1);
  assert.ok(Math.abs(light.tables[row + 14] - 0.25) < 1e-6);
  east.touch();
  assert.equal(light.needsCapture(east), true);
  const frame = new Float32Array(160);
  writeIndirectFrame3D(frame, 72, 108, light, 5);
  assert.deepEqual([...frame.subarray(108, 111)], [0, 1, 5]);
  assert.equal(frame[72], 0.25);
});

test('the shader text stands up to the checks for WGSL', () => {
  const { declareColor, irradiance, prefiltered } = INDIRECT_LIGHT_WGSL_3D;
  assert.deepEqual(lintWgsl(declareColor), []);
  for (const text of [declareColor, irradiance, prefiltered])
    assert.doesNotMatch(text, /@(?:vertex|fragment|compute)\b|undefined|NaN/);
});

test('boxes that cannot be are refused', () => {
  assert.throws(() => new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 0, 1] }), World3DError);
  assert.throws(() => new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 1, 1], fade: 0 }), World3DError);
  const light = new IndirectLight3D();
  for (let i = 0; i < 17; i++) light.reflectionProbes.push(new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 1, 1] }));
  assert.throws(() => light.update(new Scene3D(), [], 0.1), /at most 16 reflection probes/);
});
