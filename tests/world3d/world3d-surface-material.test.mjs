// SPDX-License-Identifier: Apache-2.0
// Materials whose surface (wood, stone, brick, plaster, metal, cloth, bark) is drawn by the shader in both languages.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomShader3D, createSurfaceMaterial3D, surfaceShaderSources3D } from '@egret/engine/world3d';

const KINDS = ['wood', 'stone', 'brick', 'plaster', 'metal', 'cloth', 'bark'];

// Break caught: a surface with no source for one language, a hook missing, or helpers defined twice in one shader.
test('SU01 every surface has both hooks in GLSL and WGSL, each helper defined once', () => {
  for (const kind of KINDS) {
    const s = surfaceShaderSources3D(kind);
    assert.match(s.glsl, /vec4 customFragment\(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv\)/, kind);
    assert.match(
      s.wgsl,
      /fn customFragment\(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f\) -> vec4f/,
      kind
    );
    assert.match(s.glslNormal, /vec3 customNormal\(vec3 normal, vec3 worldPosition, vec2 uv\)/, kind);
    assert.match(s.wgslNormal, /fn customNormal\(normal: vec3f, worldPosition: vec3f, uv: vec2f\) -> vec3f/, kind);
    // The engine joins the fragment and the normal hook into one shader: the helpers live in the fragment hook only.
    for (const name of ['egsHash', 'egsNoise', 'egsFbm', 'egsPlane', 'egsHeight']) {
      const glsl = s.glsl + s.glslNormal,
        wgsl = s.wgsl + s.wgslNormal;
      assert.equal(glsl.match(new RegExp('(float|vec2) ' + name + '\\(', 'g'))?.length, 1, kind + ' GLSL ' + name);
      assert.equal(wgsl.match(new RegExp('fn ' + name + '\\(', 'g'))?.length, 1, kind + ' WGSL ' + name);
    }
    // The parameters are read the same way in both.
    for (const source of [s.glsl, s.glslNormal]) assert.ok(source.includes('uCustom[0]'));
    for (const source of [s.wgsl, s.wgslNormal]) assert.ok(source.includes('material.custom[0]'));
  }
});

// Break caught: a material that does not carry its surface, its parameters, or the defaults of its kind.
test('SU02 createSurfaceMaterial3D sets the shader, its parameters and the kind of surface', () => {
  const wood = createSurfaceMaterial3D({ surface: 'wood' });
  assert.equal(wood.shader.key, 'surface-wood');
  assert.deepEqual(Array.from(wood.shader.uniforms.slice(0, 4)), [4, 0.5, 0.5, 0]);
  assert.equal(wood.vertexColors, true);
  assert.equal(wood.roughness, 0.7);
  const metal = createSurfaceMaterial3D({
    surface: 'metal',
    color: 0x9aa3ad,
    scale: 6,
    strength: 0.2,
    bump: 1,
    vertexColors: false
  });
  assert.equal(metal.metallic, 0.8);
  assert.equal(metal.vertexColors, false);
  assert.deepEqual(
    Array.from(metal.shader.uniforms.slice(0, 3)).map(v => +v.toFixed(3)),
    [6, 0.2, 1]
  );
  // Materials of one kind share the compiled program; each keeps its own parameters.
  assert.equal(createSurfaceMaterial3D({ surface: 'wood', scale: 9 }).shader.key, wood.shader.key);
  const bad = { code: 'WORLD3D_INPUT_INVALID' };
  assert.throws(() => createSurfaceMaterial3D({ surface: 'marble' }), bad);
  assert.throws(() => createSurfaceMaterial3D({ surface: 'wood', strength: 2 }), bad);
  assert.throws(() => createSurfaceMaterial3D({ surface: 'wood', scale: 0 }), bad);
  assert.throws(() => createSurfaceMaterial3D(null), bad);
  assert.throws(() => surfaceShaderSources3D('toString'), bad);
});

// Break caught: a pattern in the model's own coordinates that still reads the world in one language or one hook, so it
// slides over a moving model there only; or a world pattern changed by the choice, on models that stand still.
test('SU03 a surface in object space reads the model, and one in the world reads the world', () => {
  for (const kind of KINDS) {
    const world = surfaceShaderSources3D(kind),
      object = surfaceShaderSources3D(kind, 'object');
    assert.deepEqual(surfaceShaderSources3D(kind, 'world'), world, kind);
    for (const [name, source] of Object.entries(object)) {
      assert.match(source, /objectPosition \* /, kind + ' ' + name);
      assert.match(source, /objectNormal\)/, kind + ' ' + name);
      // The world's position is still handed to the hook, and no longer read there.
      assert.equal(source.match(/worldPosition/g).length, 1, kind + ' ' + name);
      assert.doesNotMatch(world[name], /object/, kind + ' ' + name);
    }
    for (const name of ['glslNormal', 'wgslNormal'])
      assert.match(object[name], /g = objectSlopeToWorld\(g, normal\);/, kind + ' ' + name);
  }
});

// Break caught: the two kinds of shader sharing one key, and so one program; or a flag that never reaches the renderer.
test('SU04 space chooses the shader, says so to the renderer, and is refused when it is neither', () => {
  const world = createSurfaceMaterial3D({ surface: 'wood' }).shader,
    named = createSurfaceMaterial3D({ surface: 'wood', space: 'world' }).shader,
    object = createSurfaceMaterial3D({ surface: 'wood', space: 'object', scale: 3 }).shader;
  assert.equal(named.key, world.key);
  assert.equal(named.glsl, world.glsl);
  assert.ok(!('objectSpace' in world) && !('objectSpace' in named));
  assert.equal(object.objectSpace, true);
  assert.equal(object.key, 'surface-wood-object');
  assert.equal(object.uniforms[0], 3);
  const bad = { code: 'WORLD3D_INPUT_INVALID' };
  for (const space of ['local', null, '', 1, 'World'])
    assert.throws(() => createSurfaceMaterial3D({ surface: 'wood', space }), bad, String(space));
  assert.throws(() => surfaceShaderSources3D('wood', 'view'), bad);
  // The same flag is there for a shader of your own, off unless it is asked for.
  const own = objectSpace =>
    createCustomShader3D({
      key: 'own',
      glsl: 'vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) { return color; }',
      objectSpace
    });
  assert.equal(own(true).objectSpace, true);
  for (const off of [false, undefined]) assert.ok(!('objectSpace' in own(off)));
  for (const wrong of ['object', 1, null]) assert.throws(() => own(wrong), bad, String(wrong));
});
