// SPDX-License-Identifier: Apache-2.0
// UNIT: what the engine's materials and scene capabilities add to the WebGPU shader generator. The description is
// imported from the built rendering helpers, as private geometry unit tests may be; the generator is read through
// tools/shader-variants/sources.mjs, the one module allowed to import it. Text only: the census compiles it.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHADER_SLOTS_3D,
  createMaterialExtension3D,
  defineShaderExtension3D
} from '../../packages/engine/dist/rendering/world3d/MaterialExtension3D.js';
import { loadShaderGenerators } from '../../tools/shader-variants/sources.mjs';
import { TEST_MATERIAL_EXTENSION, TEST_SCENE_EXTENSION } from '../../tools/shader-variants/test-extension.mjs';
import { enumerateShaderVariants } from '../../tools/shader-variants/variants.mjs';

const { wgsl3D, world3d } = await loadShaderGenerators();
const invalid = (run, pattern) =>
  assert.throws(run, error => error.code === 'WORLD3D_INPUT_INVALID' && pattern.test(error.message));
const budget = (run, pattern) =>
  assert.throws(run, error => error.code === 'WORLD3D_BUDGET' && pattern.test(error.message));
const lit = { lit: 'color *= 1.0;' };
let serial = 0;
/** An extension under a key of its own. */
const made = (input = {}) => defineShaderExtension3D({ key: 'unit.' + serial++, wgsl: lit, ...input });

/** The features of a plain lit draw of a geometry with normals and coordinates. */
const variants = enumerateShaderVariants({ ...(await loadShaderGenerators()) });
const FLAGS = Object.freeze({
  shading: 'standard',
  depthOnly: false,
  normal: true,
  uv: true,
  receiveShadow: true,
  environment: true,
  toneMapped: true
});
const DEPTH = Object.freeze({ shading: 'standard', depthOnly: true, normal: true, uv: true });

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

test('UNIT SX03 extensions of one draw are put in order, and what cannot stand together is refused', () => {
  const { composeExtensions3D } = wgsl3D;
  assert.equal(composeExtensions3D([], 0), undefined);
  const late = made({ order: 5 }),
    early = made({ order: -5 }),
    [a, b] = [made(), made()].sort((x, y) => (x.key < y.key ? -1 : 1));
  assert.deepEqual(composeExtensions3D([b, late, a, early], 0), [early, a, b, late]);
  invalid(() => composeExtensions3D([a, a], 0), /given twice/);
  const shade = { shade: 'return radiance;' };
  invalid(() => composeExtensions3D([made({ wgsl: shade }), made({ wgsl: shade })], 0), /both fill the slot shade/);
  const carries = { varyings: '@location(11) mine: f32,' };
  invalid(() => composeExtensions3D([made({ wgsl: carries }), made({ wgsl: carries })], 0), /both take .*11/);
  const picture = name => ({ textures: [{ name, kind: '2d' }] });
  invalid(() => composeExtensions3D([made(picture('same')), made(picture('same'))], 0), /bind the name same/);
  const three = made({ textures: ['a', 'b', 'c'].map(name => ({ name, kind: '2d' })) });
  assert.equal(composeExtensions3D([three], 1).length, 1);
  budget(() => composeExtensions3D([three], 2), /at most 4 textures .*, not 5/);
  // The bits above the count say which are arrays; they are no more textures.
  assert.equal(composeExtensions3D([three], 1 | 8).length, 1);
  const data = names => made({ drawData: names.map(name => ({ name, type: 'array<f32>' })) });
  budget(() => composeExtensions3D([data(['a', 'b', 'c']), data(['d', 'e', 'f'])], 0), /5 storage buffers/);
});

/** An extension that leaves a mark in every slot. */
const MARKS = Object.fromEntries(
  SHADER_SLOTS_3D.map(slot => [
    slot,
    slot === 'varyings'
      ? '@location(9) markVaryings: f32,'
      : '// mark ' + slot + '\n' + (slot === 'shade' ? 'return radiance;' : '')
  ])
);
const marker = made({ wgsl: MARKS });
const marked = code => [...code.matchAll(/mark(?: |V)(\w+)/g)].map(match => match[1].replace('aryings', 'varyings'));
const stage = (code, name) => code.slice(code.indexOf('@' + name));

test('UNIT SX04 every slot is filled once, in the stage and the order its description gives', () => {
  const color = wgsl3D.buildMaterialWgsl3D({ ...FLAGS, extensions: [marker] });
  assert.deepEqual([...new Set(marked(color))].sort(), [...SHADER_SLOTS_3D].sort());
  const vertex = stage(color, 'vertex').split('@fragment')[0],
    fragment = stage(color, 'fragment');
  // The function that shades by one light stands between the two stages.
  assert.deepEqual(marked(vertex), ['vertexLocal', 'vertexWorld', 'vertexOutput', 'shade']);
  assert.deepEqual(marked(fragment), [
    'base',
    'depth',
    'normal',
    'surface',
    'irradiance',
    'prefiltered',
    'lit',
    'output'
  ]);
  // A pass that keeps only depth has what moves vertices and cuts pixels, and none of the shading.
  const depth = wgsl3D.buildMaterialWgsl3D({ ...DEPTH, extensions: [marker] });
  assert.deepEqual([...new Set(marked(depth))].sort(), [
    'declare',
    'depth',
    'varyings',
    'vertexLocal',
    'vertexOutput',
    'vertexWorld'
  ]);
  assert.ok(wgsl3D.reachesDepth3D(marker));
  assert.ok(!wgsl3D.reachesDepth3D(made({ wgsl: { ...lit, declare: '// nothing', vertexOutput: '// nothing' } })));
  // An unlit surface has no lights, so none of the slots around them.
  const flat = wgsl3D.buildMaterialWgsl3D({ ...FLAGS, shading: 'unlit', environment: false, extensions: [marker] });
  for (const slot of ['normal', 'surface', 'shade', 'irradiance', 'prefiltered'])
    assert.ok(!marked(flat).includes(slot), slot);
});

test('UNIT SX05 a draw without an extension is given nothing of one, and its key says so', () => {
  const plain = wgsl3D.buildMaterialWgsl3D(FLAGS);
  assert.doesNotMatch(plain, /frameExt|previousWorld|extensionParams|customTexture|SceneOutput/);
  assert.equal(wgsl3D.buildMaterialWgsl3D({ ...FLAGS, outputs: 0, customTextures: 0 }), plain);
  const key = features => wgsl3D.shaderFeatureKey3D({ ...FLAGS, ...features });
  const keys = [
    {},
    { extensions: [marker] },
    { customTextures: 2 },
    { customTextures: 2 | 8 },
    { outputs: 1 },
    { outputs: 3 }
  ];
  assert.equal(new Set(keys.map(key)).size, keys.length);
  assert.ok(key({ extensions: [marker] }).includes(marker.key));
});

test('UNIT SX06 a custom texture keeps its number in every pass, whatever the extension beside it binds', () => {
  const beside = made({ uniforms: 4, textures: [{ name: 'tone', kind: 'cube' }] });
  const places = features =>
    [...wgsl3D.buildMaterialWgsl3D(features).matchAll(/@group\(1\) @binding\((\d+)\) var (\w+): ([^;]+);/g)]
      .filter(([, , name]) => /customTexture|tone|extension/.test(name))
      .map(([, binding, name, type]) => name + ' ' + binding + ' ' + type);
  const customTextures = 3 | (8 << 1);
  const own = [
    'customTexture0 19 texture_2d<f32>',
    'customTexture1 18 texture_2d_array<f32>',
    'customTexture2 17 texture_2d<f32>'
  ];
  assert.deepEqual(places({ ...FLAGS, customTextures }), [...own, 'customTextureSampler 21 sampler']);
  assert.deepEqual(places({ ...DEPTH, customTextures }), [...own, 'customTextureSampler 21 sampler']);
  assert.deepEqual(places({ ...FLAGS, customTextures, extensions: [beside] }), [
    'tone 16 texture_cube<f32>',
    'extensionSampler 20 sampler',
    ...own,
    'customTextureSampler 21 sampler'
  ]);
});

test('UNIT SX07 what a scene pass writes beside its color is the last thing a shader says', () => {
  const code = outputs =>
    stage(
      wgsl3D.buildMaterialWgsl3D({
        ...FLAGS,
        outputs,
        extensions: outputs & 2 ? [wgsl3D.VELOCITY_EXTENSION_3D] : undefined
      }),
      'fragment'
    );
  assert.match(code(1), /-> SceneOutput/);
  assert.match(
    code(1),
    /written\.surface = vec4f\(folded \* 0\.5 \+ 0\.5, s\.roughness, \(2\.0 \+ s\.metallic\) \/ 3\.0\);/
  );
  assert.doesNotMatch(code(1), /written\.velocity/);
  assert.match(code(2), /written\.velocity/);
  assert.doesNotMatch(code(2), /written\.surface/);
  // What has no value of its own still covers what a surface behind it wrote.
  assert.match(code(4), /written\.surface = vec4f\(0\.0\);/);
  assert.match(code(8), /written\.velocity = vec2f\(4\.0\);/);
  const moving = wgsl3D.buildMaterialWgsl3D({ ...FLAGS, outputs: 2, extensions: [wgsl3D.VELOCITY_EXTENSION_3D] });
  assert.match(moving, /const writesVelocity: bool = true;/);
});

test('UNIT SX08 the census enumerates every slot, the custom textures and the attachments, with their layouts', () => {
  const codes = variants.webgpu.map(variant => variant.code).join('\n'),
    text = extension => Object.values(extension.wgsl).map(piece => piece.trim());
  for (const extension of [TEST_MATERIAL_EXTENSION, TEST_SCENE_EXTENSION])
    for (const piece of text(extension)) assert.ok(codes.includes(piece), extension.key + ': ' + piece.slice(0, 60));
  assert.deepEqual(Object.keys(TEST_MATERIAL_EXTENSION.wgsl).sort(), [...SHADER_SLOTS_3D].sort());
  const pipelines = variants.webgpu.flatMap(variant => variant.pipelines);
  for (const { layout } of pipelines)
    assert.ok(layout === 'auto' || typeof layout === 'object' || variants.layouts[layout], layout);
  const targets = pipelines.map(({ fragment }) =>
    (fragment?.targets ?? []).slice(1).map(target => target && [target.format, target.writeMask])
  );
  const kinds = new Set(targets.filter(list => list.length).map(list => JSON.stringify(list)));
  for (const wanted of [
    [['rgb10a2unorm', undefined]],
    [null, ['rg16float', undefined]],
    [
      ['rgb10a2unorm', undefined],
      ['rg16float', undefined]
    ],
    [
      ['rgb10a2unorm', 0],
      ['rg16float', 0]
    ]
  ])
    assert.ok(kinds.has(JSON.stringify(wanted)), JSON.stringify(wanted));
  assert.ok(variants.webgl2.some(({ fragment }) => /uniform highp sampler2DArray customTexture1;/.test(fragment)));
  assert.equal(typeof world3d.createCustomShader3D, 'function');
});
