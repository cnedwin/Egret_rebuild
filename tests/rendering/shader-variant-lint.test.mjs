// SPDX-License-Identifier: Apache-2.0
// UNIT: the headless WGSL lint over every shader variant the census enumerates. The generators are read through
// tools/shader-variants/sources.mjs, the one module allowed to import them from the built engine (see the shader
// variant census section of AGENTS.md). A pass here shows that no generated WGSL module holds a reserved word, a
// keyword used as a name or the other mistakes the lint knows; it compiles nothing, which the browser census does.
// SV09 to SV14 read the text the World3D generator makes of a material's or a scene's own additions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadShaderGenerators } from '../../tools/shader-variants/sources.mjs';
import { createSpace } from '../../tools/shader-variants/design.mjs';
import {
  enumerateShaderVariants,
  GLSL_CLAUSES,
  GLSL_FACTORS,
  WGSL_CLAUSES,
  WGSL_FACTORS
} from '../../tools/shader-variants/variants.mjs';
import { lintWgsl, WGSL_KEYWORDS, WGSL_RESERVED_WORDS } from '../../tools/shader-variants/wgsl-lint.mjs';
import { TEST_MATERIAL_EXTENSION, TEST_SCENE_EXTENSION } from '../../tools/shader-variants/test-extension.mjs';
import {
  SHADER_SLOTS_3D,
  defineShaderExtension3D
} from '../../packages/engine/dist/rendering/world3d/MaterialExtension3D.js';

const generators = await loadShaderGenerators();
const variants = enumerateShaderVariants(generators);
const rules = code => lintWgsl(code).map(finding => finding.rule);

test('UNIT SV01 the word lists are those of WGSL sections 16.1 and 16.2', () => {
  assert.equal(WGSL_KEYWORDS.length, 26);
  assert.equal(new Set(WGSL_KEYWORDS).size, 26);
  assert.equal(WGSL_RESERVED_WORDS.length, 146);
  assert.equal(new Set(WGSL_RESERVED_WORDS).size, 146);
  for (const word of ['from', 'target', 'filter', 'module', 'pass', 'type', 'set', 'get', 'common', 'self'])
    assert.ok(WGSL_RESERVED_WORDS.includes(word), word);
  // Context-dependent names and predeclared types are not reserved.
  for (const word of ['vertex', 'fragment', 'location', 'texture_2d', 'sampler', 'out', 'in', 'input', 'output'])
    assert.ok(!WGSL_RESERVED_WORDS.includes(word) && !WGSL_KEYWORDS.includes(word), word);
});

test('UNIT SV02 the lint refuses the 2D spread shader as Dawn refused it, with "from" as a name', () => {
  // The shared effect spread pass once named a value "from"; a device refused it at createShaderModule.
  let spread;
  generators.sharedEffects.createSharedEffectPipeline(
    descriptor => {
      spread = descriptor.code;
      return {};
    },
    () => undefined,
    'spread'
  );
  assert.deepEqual(lintWgsl(spread), []);
  assert.match(spread, /\bsampleOrigin\b/);
  const historical = spread.replaceAll('sampleOrigin', 'from');
  const findings = lintWgsl(historical);
  assert.ok(findings.length >= 2);
  assert.ok(findings.every(finding => finding.rule === 'reserved-word' && finding.text === 'from'));
});

test('UNIT SV03 each rule of the lint refuses its own mistake and passes the corrected module', () => {
  const cases = [
    [
      'reserved-word',
      'fn f() -> f32 { let target = 1.0; return target; }',
      'fn f() -> f32 { let aim = 1.0; return aim; }'
    ],
    ['keyword-as-name', 'fn f(loop: f32) -> f32 { return loop; }', 'fn f(turn: f32) -> f32 { return turn; }'],
    ['invalid-name', 'fn f(__x: f32) -> f32 { return __x; }', 'fn f(x: f32) -> f32 { return x; }'],
    ['duplicate-declaration', 'fn f() { let a = 1; let a = 2; }', 'fn f() { let a = 1; { let a = 2; } }'],
    ['duplicate-declaration', 'struct S { a: f32, a: f32 }', 'struct S { a: f32, b: f32 }'],
    ['duplicate-declaration', 'const PI = 3.14;\nconst PI = 3.14;', 'const PI = 3.14;'],
    [
      'duplicate-binding',
      '@group(0) @binding(1) var a: texture_2d<f32>;\n@group(0) @binding(1) var b: texture_2d<f32>;',
      '@group(0) @binding(1) var a: texture_2d<f32>;\n@group(0) @binding(2) var b: texture_2d<f32>;'
    ],
    [
      'duplicate-location',
      'struct V { @location(0) a: vec4f, @location(0) b: vec4f }',
      'struct V { @location(0) a: vec4f, @location(1) b: vec4f }'
    ],
    ['unbalanced-bracket', 'fn f() { if (true) { }', 'fn f() { if (true) { } }']
  ];
  for (const [rule, wrong, right] of cases) {
    assert.deepEqual([...new Set(rules(wrong))], [rule], wrong);
    assert.deepEqual(rules(right), [], right);
  }
  // Loops of one function each declare their own counter, and a switch may start with its default.
  assert.deepEqual(
    rules('fn f() { for (var i = 0; i < 2; i++) { } for (var i = 0; i < 2; i++) { } switch 1 { default: { } } }'),
    []
  );
});

test('UNIT SV04 every WGSL module the census enumerates passes the lint', () => {
  assert.ok(variants.webgpu.length >= 150, String(variants.webgpu.length));
  const failures = variants.webgpu
    .map(variant => ({ id: variant.id, findings: lintWgsl(variant.code) }))
    .filter(row => row.findings.length);
  assert.deepEqual(failures, []);
  // Every group of the census is linted: World3D materials, post, sky and the shared 2D passes.
  assert.deepEqual([...new Set(variants.webgpu.map(variant => variant.group))].sort(), [
    'shared2d-effect',
    'shared2d-layer',
    'shared2d-pass',
    'shared2d-resolve',
    'world3d-material',
    'world3d-post',
    'world3d-sky'
  ]);
});

test('UNIT SV05 the covering designs hold every pair of values their clauses admit, and refuse unbuilt rows', () => {
  for (const space of ['wgsl', 'glsl']) {
    const design = variants.design[space];
    assert.deepEqual(design.unreachableValues, [], space);
    assert.ok(design.admittedPairs > 3000, space);
    assert.equal(design.heldAdmittedPairs, design.admittedPairs, space);
  }
  const wgsl = createSpace(WGSL_FACTORS, WGSL_CLAUSES),
    glsl = createSpace(GLSL_FACTORS, GLSL_CLAUSES);
  // Rows the renderers never build.
  for (const assumptions of [
    ['tangent', 'shading=unlit'],
    ['normalMap', 'pass=depth'],
    ['premultipliedAlpha', '!alphaBlend'],
    ['skinInstancing', 'skinning'],
    ['splat', 'map'],
    ['fragmentHook=plain', 'pass=scene-depth'],
    ['objectSpace', 'fragmentHook=none', '!normalHook']
  ])
    assert.equal(wgsl.solve(assumptions), undefined, assumptions.join(' '));
  for (const assumptions of [
    ['depthOnly', 'fog'],
    ['alphaToCoverage', 'alphaMode=blend'],
    ['skinInstancing', 'tangent'],
    ['objectSpace', 'depthOnly', 'fragmentHook=none']
  ])
    assert.equal(glsl.solve(assumptions), undefined, assumptions.join(' '));
  // Rows they do build, among them the skinned instanced draw.
  for (const assumptions of [
    ['skinning', 'instancing', 'instanceColor', 'tangent', 'vertexColor'],
    ['pass=depth', 'fragmentHook=discard', 'map', 'alphaMask'],
    ['transmission', 'softDepth', 'pass=hdr-msaa'],
    ['objectSpace', 'pass=depth', 'fragmentHook=discard', 'skinning', 'morph'],
    ['objectSpace', 'normalHook', 'fragmentHook=none', '!normal']
  ])
    assert.ok(wgsl.solve(assumptions), assumptions.join(' '));
});

test('UNIT SV06 the enumeration is the same each time, so a census and this lint read the same modules', () => {
  const again = enumerateShaderVariants(generators);
  const ids = list => list.map(variant => variant.id);
  assert.deepEqual(ids(again.webgpu), ids(variants.webgpu));
  assert.deepEqual(ids(again.webgl2), ids(variants.webgl2));
  assert.deepEqual(
    again.webgpu.map(variant => variant.code),
    variants.webgpu.map(variant => variant.code)
  );
  for (const variant of variants.webgl2) {
    assert.ok(variant.vertex.startsWith('#version 300 es'), variant.id);
    assert.ok(variant.fragment.startsWith('#version 300 es'), variant.id);
  }
});

test('UNIT SV07 every World3D material pipeline reads at most 8 vertex buffers and 16 attributes, which feed its inputs', () => {
  // WebGPU's default limits, which World3D asks its device for. A skinned instanced draw with tangents, vertex colours
  // and instance colours once read 10 buffers, and Dawn refused its pipeline.
  const bytes = { float32x2: 8, float32x3: 12, float32x4: 16, uint32x4: 16 };
  const materials = variants.webgpu.filter(variant => variant.group === 'world3d-material');
  assert.ok(materials.length >= 100, String(materials.length));
  let widest = 0;
  for (const variant of materials) {
    const declared = [
      ...(variant.code.match(/struct VertexInput \{([^}]*)\}/)?.[1] ?? '').matchAll(/@location\((\d+)\)/g)
    ].map(match => Number(match[1]));
    for (const pipeline of variant.pipelines) {
      const buffers = pipeline.vertex.buffers,
        attributes = buffers.flatMap(buffer => buffer.attributes);
      assert.ok(buffers.length <= 8 && attributes.length <= 16, variant.id);
      widest = Math.max(widest, buffers.length);
      assert.deepEqual(
        attributes.map(attribute => attribute.shaderLocation).sort((a, b) => a - b),
        declared.sort((a, b) => a - b),
        variant.id + ' feeds every input it declares, once'
      );
      for (const buffer of buffers) {
        assert.equal(buffer.arrayStride % 4, 0, variant.id);
        for (const attribute of buffer.attributes)
          assert.ok(
            attribute.offset % 4 === 0 && attribute.offset + bytes[attribute.format] <= buffer.arrayStride,
            variant.id
          );
      }
    }
  }
  // Positions, surface, skin and instances: four at most.
  assert.equal(widest, 4);
});

test('UNIT SV08 the sampled 2D programs of the WebGL2 Host read the four taps of linear-srgb directly', () => {
  // Programs that reached them through sampled() or hardwareSampled() ended the GPU process of the browser on a phone
  // with a Maleoon 910 as they linked.
  const sampled = variants.webgl2.filter(variant => /^shared2d\/(?:texel|hardware)-/.test(variant.id));
  assert.equal(sampled.length, 16);
  for (const { id, fragment } of sampled) {
    const body = /vec4 sampleCodes\([^)]*\) \{\n([\s\S]*?)\n\}\n/.exec(fragment)?.[1];
    assert.ok(body, id);
    const calls = [...body.matchAll(/\b(\w*(?:[tT]aps?|[tT]exel|[rR]egion|[sS]ampled|texelFetch|textureLod))\(/g)];
    const region = id.includes('/texel-')
      ? 'regionTap'
      : /-repeat$/.test(id)
        ? 'hardwareRegionTexel'
        : 'hardwareNearestRegion';
    assert.deepEqual(
      calls.map(match => match[1]),
      [id.includes('/texel-') ? 'pageTap' : 'hardwareTap', region],
      id
    );
    // A region's coordinate is held inside its extent while it is a float: a conversion out of range is undefined.
    assert.match(body, /vec2 held = [^;]*clamp\(at, vec2\(0\.0\), extent\)[^;]*;/, id);
    assert.match(
      body,
      /(?:regionTap\(ivec2\(held\)|hardwareRegionTexel\(ivec2\(held\), 0|hardwareNearestRegion\(held, extent)\)/,
      id
    );
  }
});

// What the engine's own materials and scene capabilities add to the WebGPU generator. How a description is refused is
// checked in tests/world3d/world3d-shader-extensions-unit.test.mjs.
const { wgsl3D, world3d } = generators;
const refused = code => (run, pattern) =>
  assert.throws(run, error => error.code === code && pattern.test(error.message));
const invalid = refused('WORLD3D_INPUT_INVALID'),
  budget = refused('WORLD3D_BUDGET');
const lit = { lit: 'color *= 1.0;' };
let serial = 0;
/** An extension under a key of its own. */
const made = (input = {}) => defineShaderExtension3D({ key: 'lint.' + serial++, wgsl: lit, ...input });

/** The features of a plain lit draw of a geometry with normals and coordinates. */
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

test('UNIT SV09 extensions of one draw are put in order, and what cannot stand together is refused', () => {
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

test('UNIT SV10 every slot is filled once, in the stage and the order its description gives', () => {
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

test('UNIT SV11 a draw without an extension is given nothing of one, and its key says so', () => {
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

test('UNIT SV12 a custom texture keeps its number in every pass, whatever the extension beside it binds', () => {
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

test('UNIT SV13 what a scene pass writes beside its color is the last thing a shader says', () => {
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
    /written\.surface = vec4f\(folded \* 0\.5 \+ 0\.5, \(floor\(clamp\(s\.roughness,.*\) \/ 1023\.0, \(2\.0 \+ s\.metallic\) \/ 3\.0\);/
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

test('UNIT SV14 the census enumerates every slot, the custom textures and the attachments, with their layouts', () => {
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

test('UNIT SV15 the shaders of masses read their own rows on both backends, and hide a share of the pixels where they fade', () => {
  const wgsl = variants.webgpu.filter(({ id }) => id.startsWith('material/extension-mass')),
    glsl = variants.webgl2.filter(({ id }) => id.startsWith('material/mass-'));
  assert.ok(wgsl.length >= 100, String(wgsl.length));
  assert.ok(glsl.length >= 50, String(glsl.length));
  for (const { id, code, pipelines } of wgsl) {
    assert.match(code, /@group\(3\) @binding\(2\) var<storage, read> massRows: array<vec4u>;/, id);
    // No stream of matrices: the rows are read by the number of the instance.
    assert.ok(
      pipelines.every(({ vertex }) => vertex.buffers.every(buffer => buffer.stepMode !== 'instance')),
      id
    );
    assert.equal(code.includes('egretMassHidden(input.clip.xy'), id.includes('-fading'), id);
  }
  for (const { id, vertex, fragment } of glsl) {
    assert.ok(vertex.includes('layout(location = 8) in vec4 aMassPlace;') && !vertex.includes('in mat4 '), id);
    assert.equal(fragment.includes('if (egretMassHidden()) discard;'), id.includes('-fading'), id);
    assert.equal(fragment.includes('egretImpostorRead();'), id.includes('impostor'), id);
  }
  // Text that no longer fits says so, instead of drawing something else.
  const { vertex, fragment } = glsl[0];
  assert.throws(() => generators.materialWebGL2.massSources3D({ vertex, fragment }, false, false), {
    code: 'WORLD3D_SHADER_FAILED'
  });
});

test('UNIT SV16 the census compiles the end of screen reflections with and without the light probes of a scene', () => {
  const ids = variants.webgpu.map(variant => variant.id);
  for (const name of ['resolve', 'resolve-probes'])
    assert.equal(ids.filter(id => id === 'post/reflections/' + name).length, 1, name);
});

test('UNIT SV17 rock profiles use a four-component normal in both colour passes and leave depth and old hooks alone', () => {
  const row = (list, profile, pass) => {
    const id = 'material/profile-' + profile + '-' + pass;
    const variant = list.find(v => v.id === id || v.also.includes(id));
    assert.ok(variant, id);
    return variant;
  };
  for (const pass of ['color', 'maximal']) {
    const wgsl = row(variants.webgpu, 'rock', pass);
    assert.match(wgsl.flags.featureKey, /\bnormalRoughness\b/);
    assert.match(wgsl.code, /fn customNormal\([^\n]*\) -> vec4f/);
    assert.match(wgsl.code, /n = normalize\(normalResult\.xyz\)/);
    assert.match(wgsl.code, /s\.roughness = material\.surface\.y \* normalResult\.w/);
    const glsl = row(variants.webgl2, 'rock', pass);
    assert.ok(glsl.flags.defines.includes('CUSTOM_NORMAL'));
    assert.ok(glsl.flags.defines.includes('NORMAL_ROUGHNESS'));
    assert.match(glsl.fragment, /vec4 customNormal\(/);
    assert.match(glsl.fragment, /s\.roughness \*= normalResult\.w/);
    if (pass === 'color') {
      // A rock prototype carries vertex colours and has no texture coordinates.
      assert.match(wgsl.flags.featureKey, /\bvertexColor\b/);
      assert.doesNotMatch(wgsl.flags.featureKey, /\buv\b/);
      assert.ok(glsl.flags.defines.includes('USE_VERTEX_COLOR'));
    }
  }
  const depth = row(variants.webgl2, 'rock', 'depth');
  assert.doesNotMatch(depth.fragment, /#define (?:CUSTOM_NORMAL|NORMAL_ROUGHNESS)\b/);
  const old = 'surface-stone-object';
  assert.doesNotMatch(row(variants.webgpu, old, 'color').flags.featureKey, /\bnormalRoughness\b/);
  assert.ok(!row(variants.webgl2, old, 'color').flags.defines.includes('NORMAL_ROUGHNESS'));
});
