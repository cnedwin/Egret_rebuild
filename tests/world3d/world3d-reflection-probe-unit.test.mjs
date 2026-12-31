// SPDX-License-Identifier: Apache-2.0
// UNIT: which reflection probes a place uses and where it looks in their pictures, imported from the built rendering
// helpers as private geometry unit tests may be, and the text that does the same in the shader. What the shader draws
// needs a graphics card and is not checked here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { IndirectLight3D, ReflectionProbe3D, Scene3D, SkyLight3D, World3DError } from '@egret/engine/world3d';
import {
  INDIRECT_LIGHT_EXTENSION_3D,
  INDIRECT_LIGHT_WGSL_3D,
  writeIndirectFrame3D
} from '../../packages/engine/dist/web/world3d/probeShader3D.js';
import { characterProgram3D } from '../../packages/engine/dist/rendering/world3d/characterShader3D.js';
import { composeExtensions3D } from '../../packages/engine/dist/web/world3d/shaderExtensions3D.js';
import { ReflectionCaptures3D } from '../../packages/engine/dist/rendering/world3d/ReflectionCaptures3D.js';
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

/** A light with nothing but an even sky, and what a renderer does with it once a frame. */
function lone(...probes) {
  const light = new IndirectLight3D(),
    captures = new ReflectionCaptures3D(),
    scene = new Scene3D(),
    dark = { ambient: [0, 0, 0], hemisphereSky: [0, 0, 0], hemisphereGround: [0, 0, 0], directionalLights: [] };
  light.skyLight = new SkyLight3D().addAmbient(1, 1, 1);
  light.reflectionProbes.push(...probes);
  const frame = () => {
    light.update(scene, dark);
    captures.update(light);
  };
  /** Take the sides that are left; gives them as probe and side. */
  const take = (most = 100) => {
    const sides = [];
    for (let turn; sides.length < most && (turn = captures.next(light)); captures.taken())
      sides.push([turn.probe, turn.slot, turn.face]);
    return sides;
  };
  return { light, captures, frame, take, row: i => captures.table.subarray(i * 16, i * 16 + 16) };
}

test('a picture counts only once it was taken, comes in over a few frames and follows the light', () => {
  const { light, captures, frame, take, row } = lone(east);
  frame();
  assert.deepEqual([light.picturesLeft, captures.count, row(0)[11]], [1, 1, 0]);
  assert.deepEqual(
    take(),
    [0, 1, 2, 3, 4, 5].map(face => [east, 0, face])
  );
  frame();
  assert.equal(light.picturesLeft, 0);
  assert.ok(row(0)[11] > 0 && row(0)[11] < 1);
  for (let i = 0; i < 25; i++) frame();
  assert.equal(row(0)[11], 1);
  assert.ok(Math.abs(row(0)[14] - 1) < 1e-6);
  // Evening: the picture was taken in brighter light.
  light.skyLight.clear().addAmbient(0.25, 0.25, 0.25);
  frame();
  assert.ok(Math.abs(row(0)[14] - 0.25) < 1e-6);
  assert.deepEqual(take(), [], 'a change of light alone takes no picture');
  const block = new Float32Array(160);
  writeIndirectFrame3D(block, 72, 108, light, captures.count, 5);
  assert.deepEqual([...block.subarray(108, 112)], [0, 1, 5, 0]);
  assert.equal(block[72], 0.25);
  // Moved furniture: the old picture shows until the new one is whole.
  east.touch();
  frame();
  assert.equal(light.picturesLeft, 1);
  assert.equal(take(5).length, 5);
  frame();
  assert.equal(row(0)[11], 1);
  assert.equal(take().length, 1);
});

test('a picture of a room that no sky reaches keeps its brightness, as lamps light what it shows', () => {
  const { light, captures, frame, take, row } = lone(east),
    { brightnessAt } = light;
  let sky = 0;
  light.brightnessAt = () => sky;
  const shown = value => {
    sky = value;
    light.changedAt++;
    captures.update(light);
    return row(0)[14];
  };
  frame();
  take();
  assert.equal(shown(0), 1);
  // A door opens: brighter, and back again when it closes. No step where the room starts to count as lit.
  assert.ok(shown(0.005) > 1 && shown(0.005) < 2);
  assert.equal(shown(0), 1);
  assert.equal(shown(1), 8);
  // Taken by day, a picture still fades to nothing with the day.
  light.brightnessAt = brightnessAt;
  const day = lone(east);
  day.frame();
  day.take();
  day.light.skyLight.clear();
  day.frame();
  assert.ok(Math.abs(day.row(0)[14]) < 1e-6);
});

test('a brightness or fade that is no number leaves finite numbers for the shader', () => {
  const probe = new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 1, 1] }),
    table = new Float32Array(16);
  for (const value of [NaN, -3, -Infinity, undefined, Infinity]) {
    probe.fade = value;
    probe.intensity = value === Infinity ? 1 : value;
    probe.writeTable(table, 0, 0, 1, 2);
    assert.ok(table.every(Number.isFinite), `${value}: ${table}`);
    assert.ok(table[7] > 0 && table[14] >= 0, `${value}: ${table}`);
  }
});

test('pictures keep their places while probes come and go, and new ones are taken before stale ones', () => {
  const { light, captures, frame, take, row } = lone(yard, east);
  frame();
  assert.equal(take().length, 12);
  const place = probe => captures.table[rowOf(captures, light, probe) + 3];
  frame();
  const kept = place(yard);
  yard.touch();
  light.reflectionProbes.splice(1, 1, west);
  frame();
  assert.equal(place(yard), kept);
  assert.equal(captures.slots, 2);
  const sides = take();
  assert.equal(sides[0][0], west);
  assert.equal(sides[6][0], yard);
  // One that is moved while it is taken begins again with its first side.
  west.touch();
  frame();
  take(3);
  west.touch();
  frame();
  assert.deepEqual(captures.next(light).face, 0);
  // Two of one probe are one.
  light.reflectionProbes.push(west);
  frame();
  assert.equal(captures.count, 2);
  assert.ok(row(0).length === 16);
});
/** Where a probe's row begins: rows go by priority and size. */
const rowOf = (captures, light, probe) =>
  [...new Set(light.reflectionProbes)].sort(compareReflectionProbes3D).indexOf(probe) * 16;

test('the shader text stands up to the checks for WGSL', () => {
  const { declareColor, irradiance, prefiltered } = INDIRECT_LIGHT_WGSL_3D;
  assert.deepEqual(lintWgsl(declareColor), []);
  for (const text of [declareColor, irradiance, prefiltered])
    assert.doesNotMatch(text, /@(?:vertex|fragment|compute)\b|undefined|NaN/);
});

test('the materials of a person tint and keep the light of the probes, and not the open sky before them', () => {
  for (const kind of ['skin', 'hair', 'eye', 'silk']) {
    const person = characterProgram3D(kind, []);
    assert.match(person.wgsl.irradiance, /irradiance \*= mix/, kind);
    assert.deepEqual(composeExtensions3D([person, INDIRECT_LIGHT_EXTENSION_3D], 0), [
      INDIRECT_LIGHT_EXTENSION_3D,
      person
    ]);
  }
});

test('hair tells screen reflections of a rough surface, once its own light is done', () => {
  const { wgsl } = characterProgram3D('hair', []);
  assert.match(wgsl.lit, /egretInk[^]*s\.roughness = 1\.0;\s*$/);
  for (const kind of ['skin', 'eye', 'silk'])
    assert.doesNotMatch(characterProgram3D(kind, []).wgsl.lit, /s\.roughness/);
});

test('boxes that cannot be are refused', () => {
  assert.throws(() => new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 0, 1] }), World3DError);
  assert.throws(() => new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 1, 1], fade: 0 }), World3DError);
  const light = new IndirectLight3D();
  for (let i = 0; i < 17; i++) light.reflectionProbes.push(new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 1, 1] }));
  assert.throws(() => new ReflectionCaptures3D().update(light), /at most 16 reflection probes/);
  assert.throws(() => new ReflectionProbe3D({ min: [0, 0, 0], max: [1, 1, 1], near: 5, far: 2 }), /far must lie/);
});
