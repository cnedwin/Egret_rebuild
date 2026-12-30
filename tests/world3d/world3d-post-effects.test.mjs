// SPDX-License-Identifier: Apache-2.0
// The settings of reflections, automatic exposure, motion blur and color tables, through the public entries: which
// values are refused and in what words, what a .cube file must hold, and that a table read, made by a function or
// sampled gives the colors it should. What the effects draw needs a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { World3DError } from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import {
  COLOR_LUT_LIMITS_3D,
  bakeColorLut3D,
  createAutoExposure3D,
  createColorGrade3D,
  createColorLut3D,
  createMotionBlur3D,
  createScreenReflections3D,
  parseCubeLut3D
} from '@egret/engine/webgpu/world3d';

const refuses = (work, code, words) =>
  assert.throws(work, error => {
    assert.ok(error instanceof World3DError, String(error));
    assert.equal(error.code, code);
    assert.match(error.message, words);
    return true;
  });
const near = (actual, expected, by = 1e-6) =>
  expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) <= by, `${i}: ${actual[i]} is not ${value}`));

/** A .cube file of two steps whose colors are what `color` says, red changing fastest. */
function cubeText({ head = 'LUT_3D_SIZE 2', color = (r, g, b) => [r, g, b], end = '\n' } = {}) {
  const lines = [head];
  for (let b = 0; b < 2; b++)
    for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) lines.push(color(r, g, b).join(' '));
  return lines.join(end) + end;
}

test('PE01 a .cube file is read with red fastest, whatever its line ends, comments and title', () => {
  const swap = (r, g, b) => [b, r * 0.5, g];
  for (const end of ['\n', '\r\n']) {
    const head = ['\uFEFF# made by hand', 'TITLE "Rainy dusk"', '', '\tLUT_3D_SIZE  2'].join(end);
    const lut = parseCubeLut3D(cubeText({ head, color: swap, end }));
    assert.equal(lut.size, 2);
    assert.equal(lut.name, 'Rainy dusk');
    const out = [0, 0, 0];
    lut.sample(out, 1, 0, 0);
    near(out, [0, 0.5, 0]);
    lut.sample(out, 0, 0, 1);
    near(out, [1, 0, 0]);
    lut.sample(out, 0.25, 0.5, 0.75);
    near(out, [0.75, 0.125, 0.5]);
  }
  assert.equal(parseCubeLut3D(cubeText(), { name: 'mine' }).name, 'mine');
});

test('PE02 the domain of a .cube file moves its first and last step, and colors outside take the nearest', () => {
  const out = [0, 0, 0];
  const wide = parseCubeLut3D(cubeText({ head: 'LUT_3D_SIZE 2\nDOMAIN_MIN 0 -1 0.5\nDOMAIN_MAX 2 1 1' }));
  wide.sample(out, 1, 0, 0.75);
  near(out, [0.5, 0.5, 0.5]);
  const ranged = parseCubeLut3D(cubeText({ head: 'LUT_3D_INPUT_RANGE 0.25 0.75\nLUT_3D_SIZE 2' }));
  ranged.sample(out, 0.5, 0, 1);
  near(out, [0.5, 0, 1]);
});

test('PE03 a .cube file that is not whole is refused with its line and what is wrong', () => {
  const bad = (text, words, code = 'WORLD3D_INPUT_INVALID') => refuses(() => parseCubeLut3D(text), code, words);
  bad('', /no LUT_3D_SIZE/);
  bad('0 0 0\nLUT_3D_SIZE 2', /line 1: a color comes before/);
  bad('LUT_3D_SIZE 2\n0 0 0\n1 1', /line 3: a color has three numbers, not 2/);
  bad('LUT_3D_SIZE 2\n0 0 0x', /line 2: "0x" is not a number/);
  bad('LUT_3D_SIZE 2\n0 0 0\n', /ends after 1 of the 8 colors/);
  bad(cubeText() + '1 1 1\n', /line 10: more colors than the 8/);
  bad('LUT_1D_SIZE 16\n', /line 1: LUT_1D_SIZE.*3D table/);
  bad('LUT_3D_SIZE 2\nLUT_3D_SIZE 2\n', /line 2: LUT_3D_SIZE is given twice/);
  bad('LUT_3D_SIZE 2.5\n', /whole number from 2 to 65/);
  bad('LUT_3D_SIZE 128\n', /at most 65/, 'WORLD3D_BUDGET');
  bad('LOOK_SIZE 2\n', /line 1: "LOOK_SIZE" is not understood/);
  bad(cubeText({ head: 'LUT_3D_SIZE 2\nDOMAIN_MAX 0 1 1' }), /domainMax is more than domainMin/);
  refuses(() => parseCubeLut3D(new Uint8Array(4)), 'WORLD3D_INPUT_INVALID', /is text/);
});

test('PE04 a table made of a function has its colors, 32 steps wide, and an untouched color stays', () => {
  const lut = bakeColorLut3D((out, r, g) => {
    out[0] = r * 0.5;
    out[1] = 1 - g;
  });
  assert.equal(lut.size, 32);
  assert.equal(lut.data.length, 32 ** 3 * 3);
  const out = [0, 0, 0];
  for (const [r, g, b] of [
    [0, 0, 0],
    [1, 1, 1],
    [0.3, 0.6, 0.9]
  ]) {
    lut.sample(out, r, g, b);
    near(out, [r * 0.5, 1 - g, b]);
  }
  refuses(() => bakeColorLut3D(null), 'WORLD3D_INPUT_INVALID', /function/);
  refuses(() => bakeColorLut3D(out => void (out[2] = NaN), { size: 2 }), 'WORLD3D_INPUT_INVALID', /number 2 /);
  refuses(() => createColorLut3D({ size: 3, data: [0] }), 'WORLD3D_INPUT_INVALID', /1 numbers; size 3 needs 81/);
  assert.deepEqual({ ...COLOR_LUT_LIMITS_3D }, { minSize: 2, maxSize: 65 });
});

test('PE05 a grade names its tables and refuses a disposed one and shares outside 0 to 1', () => {
  const lut = bakeColorLut3D(() => {}, { size: 2 }),
    next = bakeColorLut3D(() => {}, { size: 4 });
  const grade = createColorGrade3D({ lut, next, blend: 0.25 });
  assert.deepEqual([grade.enabled, grade.blend, grade.intensity], [true, 0.25, 1]);
  refuses(() => (grade.blend = 1.1), 'WORLD3D_INPUT_INVALID', /grade\.blend is between 0 and 1/);
  refuses(() => (grade.intensity = -1), 'WORLD3D_INPUT_INVALID', /grade\.intensity/);
  assert.equal(grade.blend, 0.25, 'a refused value changes nothing');
  refuses(() => createColorGrade3D({ lut: {} }), 'WORLD3D_INPUT_INVALID', /ColorLut3D/);
  grade.next = undefined;
  next.dispose();
  refuses(() => (grade.next = next), 'WORLD3D_DISPOSED', /grade\.next/);
});

test('PE06 the settings of every effect have their defaults and refuse what they cannot use', () => {
  const reflections = createScreenReflections3D({ thickness: 0.2 });
  assert.deepEqual(
    [reflections.enabled, reflections.intensity, reflections.maxRoughness, reflections.maxDistance],
    [true, 1, 0.6, 60]
  );
  assert.equal(reflections.thickness, 0.2);
  refuses(() => (reflections.maxRoughness = 2), 'WORLD3D_INPUT_INVALID', /maxRoughness is between 0 and 1/);
  refuses(() => createScreenReflections3D({ maxDistance: 0 }), 'WORLD3D_INPUT_INVALID', /maxDistance is more than 0/);

  const exposure = createAutoExposure3D({ min: 0.5, max: 2 });
  assert.deepEqual([exposure.min, exposure.max, exposure.fixed, exposure.cuts], [0.5, 2, undefined, 0]);
  refuses(() => exposure.setRange(2, 1), 'WORLD3D_INPUT_INVALID', /max is not less than min/);
  assert.deepEqual([exposure.min, exposure.max], [0.5, 2]);
  refuses(() => (exposure.darkTime = -1), 'WORLD3D_INPUT_INVALID', /darkTime is 0 or more/);
  refuses(() => (exposure.fixed = 0), 'WORLD3D_INPUT_INVALID', /fixed is more than 0/);
  refuses(() => (exposure.compensation = NaN), 'WORLD3D_INPUT_INVALID', /compensation/);
  exposure.cut();
  assert.equal(exposure.cuts, 1);

  const blur = createMotionBlur3D();
  assert.deepEqual([blur.enabled, blur.shutter, blur.maxLength], [true, 0.5, 0.02]);
  refuses(() => (blur.shutter = 1.5), 'WORLD3D_INPUT_INVALID', /shutter is between 0 and 1/);
  refuses(() => (blur.maxLength = 0.2), 'WORLD3D_INPUT_INVALID', /at most 0\.05/);
});

test('PE07 both backend entries give the same settings, so a game names them once', () => {
  assert.equal(webgl2.createScreenReflections3D, createScreenReflections3D);
  assert.equal(webgl2.parseCubeLut3D, parseCubeLut3D);
});
