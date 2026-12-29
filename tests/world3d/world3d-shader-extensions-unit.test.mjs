// SPDX-License-Identifier: Apache-2.0
// UNIT: how the engine's materials describe what they add to a shader. The description is imported from the built
// rendering helpers, as private geometry unit tests may be. What the generator makes of a description is checked in
// tests/rendering/shader-variant-lint.test.mjs, the one test that reads the generators.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMaterialExtension3D,
  defineShaderExtension3D
} from '../../packages/engine/dist/rendering/world3d/MaterialExtension3D.js';

const invalid = (run, pattern) =>
  assert.throws(run, error => error.code === 'WORLD3D_INPUT_INVALID' && pattern.test(error.message));
const budget = (run, pattern) =>
  assert.throws(run, error => error.code === 'WORLD3D_BUDGET' && pattern.test(error.message));
const lit = { lit: 'color *= 1.0;' };
let serial = 0;
/** An extension under a key of its own. */
const made = (input = {}) => defineShaderExtension3D({ key: 'unit.' + serial++, wgsl: lit, ...input });

test('UNIT SX01 an extension that could not work is refused with what is wrong and what to do', () => {
  invalid(() => made({ key: 'two words' }), /letters, digits/);
  invalid(() => made({ wgsl: { finish: 'x' } }), /no slot finish; slots are declare, /);
  invalid(() => made({ wgsl: { lit: ' ' } }), /leaves slot lit without text/);
  invalid(() => made({ wgsl: { declare: '@fragment fn other() {}' } }), /entry point/);
  invalid(() => made({ uniforms: 6 }), /multiple of 4 floats, not 6/);
  budget(() => made({ uniforms: 132 }), /128/);
  budget(() => made({ textures: Array.from({ length: 5 }, (_, i) => ({ name: 't' + i, kind: '2d' })) }), /4 textures/);
  budget(
    () => made({ drawData: Array.from({ length: 6 }, (_, i) => ({ name: 'd' + i, type: 'array<f32>' })) }),
    /5 st/
  );
  invalid(() => made({ textures: [{ name: 'a b', kind: '2d' }] }), /the name a b/);
  invalid(
    () => made({ textures: [{ name: 'a', kind: '2d' }], drawData: [{ name: 'a', type: 'array<f32>' }] }),
    /name a/
  );
  invalid(() => made({ wgsl: { varyings: '@location(7) mine: f32,' } }), /@location\(8\) to @location\(15\), not 7/);
  // One key stands for one text, because pipelines are found by it.
  const first = defineShaderExtension3D({ key: 'unit.once', wgsl: lit });
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.wgsl) && Object.isFrozen(first.textures));
  assert.deepEqual(defineShaderExtension3D({ key: 'unit.once', wgsl: lit }), first);
  invalid(() => defineShaderExtension3D({ key: 'unit.once', wgsl: { lit: 'color *= 2.0;' } }), /its own key/);
});

test('UNIT SX02 a material carries as many numbers as the extension asked for, and only textures it names', () => {
  const program = made({ uniforms: 8, textures: [{ name: 'layers', kind: '2d-array' }] });
  const carried = createMaterialExtension3D(program, { uniforms: [1, 2, 3] });
  assert.deepEqual([...carried.uniforms], [1, 2, 3, 0, 0, 0, 0, 0]);
  budget(() => createMaterialExtension3D(program, { uniforms: new Array(9).fill(0) }), /holds 8 floats, not 9/);
  invalid(() => createMaterialExtension3D(program, { textures: { layer: undefined } }), /no texture named layer/);
});
