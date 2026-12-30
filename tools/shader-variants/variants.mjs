// SPDX-License-Identifier: Apache-2.0
// The shader variants the engine can build, on WebGPU (WGSL) and WebGL2 (GLSL ES 3.00), enumerated from the flag
// spaces of the engine's own generators. Nothing here compiles: lintWgsl reads the WGSL headlessly, and the browser
// census compiles every variant on a device. The generators are passed in (see sources.mjs), so this module imports
// nothing and every caller enumerates the same variants.
//
// World3D materials. The WGSL generator buildMaterialWgsl3D takes a ShaderFeatures3D; the GLSL generator takes a
// Material3D and the renderer's variant bits (buildMaterialDefinesWebGL23D, then buildMaterialShader3D). Their cross
// products are far too large, so each space gets a covering design (design.mjs): every value of every factor in its
// smallest row, every pair of values that the space admits, and maximal rows for every shading in each kind of pass.
// The clauses below are the conditions under which the renderers set each flag: WebGPURenderer3D.features() and
// pipeline() for WGSL, WebGL2Renderer3D.meshProgramVariant() and programRequest() for GLSL. A row the clauses refuse
// is one the renderer never builds; a variant the clauses admit wrongly can fail without an engine bug, and the flags
// its report gives lead to the clause to look at. Profiles add the materials the engine itself makes with shader hooks.
//
// Everything else is enumerated whole: the World3D post-processing, sky, mipmap and depth-resolve shaders, and the
// shared 2D passes, effects, resolves and kept layers of both Hosts, with the pipeline descriptors the engine builds.
import { completeRow, coveringDesign, createSpace, flag } from './design.mjs';
import {
  extendedLayout,
  extensionRows,
  massPrograms,
  outputTargets,
  textureHooks,
  textureMaterials,
  withAdditions
} from './extensions.mjs';

const SHADINGS = ['unlit', 'lambert', 'phong', 'standard', 'toon', 'matcap'];
const LIT = ['shading=lambert', 'shading=phong', 'shading=standard', 'shading=toon'];
const COLOR_PASSES = ['canvas', 'canvas-single', 'target', 'hdr', 'hdr-msaa'];
const DEPTH_PASSES = ['depth', 'scene-depth'];
const COLOR = COLOR_PASSES.map(pass => 'pass=' + pass);

// Hooks the census plugs into materials. They read only what the hook contract offers: their arguments, the material's
// custom parameters, PI and the scene and surface distances and pixel, which a depth pass that runs a fragment hook
// declares too. The discarding fragment hook is the one a depth pass runs.
const TEST_HOOKS = Object.freeze({
  wgsl: {
    plain: `
fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
    let fade = clamp((sceneDistance - surfaceDistance) * material.custom[0].x, 0.0, 1.0);
    let wave = 0.5 + 0.5 * sin(PI * uv.x + surfacePixel.y * material.custom[0].z);
    return vec4f(color.rgb * wave + normal * material.custom[0].w + worldPosition * material.custom[1].w, color.a * fade);
}`,
    discard: `
fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
    let fade = clamp((sceneDistance - surfaceDistance) * material.custom[0].x, 0.0, 1.0);
    if (color.a * fade < material.custom[0].y + 0.0 * surfacePixel.x) { discard; }
    return vec4f(color.rgb * (0.5 + 0.5 * sin(PI * uv.y)) + normal * material.custom[0].w + worldPosition * material.custom[1].w, color.a * fade);
}`,
    vertex: `
fn customVertex(worldPosition: vec3f, localPosition: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {
    return worldPosition + normal * (material.custom[1].x * sin(localPosition.y * material.custom[1].y + uv.x) * color.a);
}`,
    normal: `
fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f {
    return normal + vec3f(sin(worldPosition.x * material.custom[2].x), 0.0, cos(uv.y * material.custom[2].y)) * material.custom[2].z;
}`,
    post: `
fn customPost(color: vec3f, uv: vec2f) -> vec3f {
    return mix(color, sceneColor(uv), params.custom[0].x) * (1.0 + params.custom[0].y * sceneDepth(uv));
}`,
    // What an effect of the engine puts into the composite: exposure(), then gradeOf().
    exposure: `
@group(0) @binding(7) var meter: texture_2d<f32>;
fn exposure() -> f32 { return textureLoad(meter, vec2i(0), 0).x; }
`,
    grade: first => `
@group(0) @binding(${first}) var table: texture_3d<f32>;
@group(0) @binding(${first + 1}) var tableSampler: sampler;
fn gradeOf(c: vec3f) -> vec3f { return textureSampleLevel(table, tableSampler, c, 0.0).rgb; }
`,
    // Calls everything a list pass has.
    postPass: `
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    let far = sceneDepth(uv) + rawDepth(uv) + distance(worldPosition(uv), params.cameraPosition.xyz);
    let facing = sceneNormal(uv) * (1.0 - sceneRoughness(uv));
    let blurred = sceneColor(uv - (sceneVelocity(uv) + cameraVelocity(uv)) * params.time.w * params.size.zw * params.resolution.xy);
    let looked = textureSampleLevel(customTexture0, customTextureSampler, uv, 0.0).rgb * textureLoad(customTexture1, vec2i(0), 0).rgb;
    return mix(color, blurred + looked, params.custom[15].w) * (1.0 + far * params.custom[0].x) + facing * params.custom[0].y;
}`,
    // The same with its own numbers.
    postPassData: `
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    return color * postData(i32(uv.x * 300.0) - 20).rgb + sceneColor(uv) * postData(3).w;
}`
  },
  glsl: {
    plain: `
vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    float fade = clamp((sceneDistance - surfaceDistance) * uCustom[0].x, 0.0, 1.0);
    float wave = 0.5 + 0.5 * sin(PI * uv.x + surfacePixel.y * uCustom[0].z);
    return vec4(color.rgb * wave + normal * uCustom[0].w + worldPosition * uCustom[1].w, color.a * fade);
}`,
    discard: `
vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    float fade = clamp((sceneDistance - surfaceDistance) * uCustom[0].x, 0.0, 1.0);
    if (color.a * fade < uCustom[0].y + 0.0 * surfacePixel.x) discard;
    return vec4(color.rgb * (0.5 + 0.5 * sin(PI * uv.y)) + normal * uCustom[0].w + worldPosition * uCustom[1].w, color.a * fade);
}`,
    vertex: `
vec3 customVertex(vec3 worldPosition, vec3 localPosition, vec3 normal, vec2 uv, vec4 color) {
    return worldPosition + normal * (uCustom[1].x * sin(localPosition.y * uCustom[1].y + uv.x) * color.a);
}`,
    normal: `
vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv) {
    return normal + vec3(sin(worldPosition.x * uCustom[2].x), 0.0, cos(uv.y * uCustom[2].y)) * uCustom[2].z;
}`,
    post: `
vec3 customPost(vec3 color, vec2 uv) {
    return mix(color, sceneColor(uv), uPostCustom[0].x) * (1.0 + uPostCustom[0].y * sceneDepth(uv));
}`,
    postPass: `
vec3 postPass(vec3 color, vec2 uv) {
    float far = sceneDepth(uv) + rawDepth(uv) + distance(worldPosition(uv), uCameraPosition.xyz);
    vec3 facing = sceneNormal(uv) * (1.0 - sceneRoughness(uv));
    vec3 blurred = sceneColor(uv - (sceneVelocity(uv) + cameraVelocity(uv)) * uTime.w * uSize.zw * uResolution.xy);
    vec3 looked = texture(customTexture0, uv).rgb * texelFetch(customTexture1, ivec2(0), 0).rgb;
    return mix(color, blurred + looked, uPostCustom[15].w) * (1.0 + far * uPostCustom[0].x) + facing * uPostCustom[0].y;
}`,
    postPassData: `
vec3 postPass(vec3 color, vec2 uv) {
    return color * postData(int(uv.x * 300.0) - 20).rgb + sceneColor(uv) * postData(3).w;
}`
  }
});
export { TEST_HOOKS };
// The same hooks where the material declares objectSpace: they read all that such a hook is given besides.
const inObjectSpace = hook =>
  hook
    .replace('worldPosition * ', '(objectPosition + objectNormal) * ')
    .replace('return normal + ', 'return normal - objectSlopeToWorld(objectNormal * objectPosition.x, normal) + ');
const testHook = (language, name, objectSpace) =>
  objectSpace ? inObjectSpace(TEST_HOOKS[language][name]) : TEST_HOOKS[language][name];

const discards = source => source !== undefined && /\bdiscard\b/.test(source);
const lit = shading => shading !== 'unlit' && shading !== 'matcap';

// ---- The WGSL material space -------------------------------------------------------------------------------------

const WGSL_FLAGS = [
  'normal',
  'uv',
  'tangent',
  'vertexColor',
  'uv1',
  'skinning',
  'skinInstancing',
  'morph',
  'morphNormals',
  'instancing',
  'instanceColor',
  'gpuParticles',
  'billboard',
  'screenSpace',
  'map',
  'mapFromTarget',
  'normalMap',
  'normalFromTarget',
  'normalTwoChannel',
  'metallicRoughnessMap',
  'metallicRoughnessFromTarget',
  'occlusionMap',
  'occlusionFromTarget',
  'occlusionUv1',
  'emissiveMap',
  'emissiveFromTarget',
  'emissiveUv1',
  'lightMap',
  'lightFromTarget',
  'lightUv1',
  'splat',
  'reflectionMap',
  'alphaMask',
  'alphaBlend',
  'premultipliedAlpha',
  'flatShading',
  'doubleSided',
  'discardFar',
  'discardNear',
  'receiveShadow',
  'environment',
  'fog',
  'toneMapped',
  'transmission',
  'softDepth',
  'vertexHook',
  'normalHook',
  'objectSpace'
];
/**
 * The WGSL factors: the shading, the pass the variant is drawn in (it sets depthOnly, linearOutput and, with a cut-out
 * material, alphaToCoverage), the flags of ShaderFeatures3D, and the hooks (a fragment hook that may discard).
 */
export const WGSL_FACTORS = [
  { name: 'shading', values: SHADINGS },
  { name: 'pass', values: [...COLOR_PASSES, ...DEPTH_PASSES] },
  ...WGSL_FLAGS.map(flag),
  { name: 'fragmentHook', values: ['none', 'plain', 'discard'] }
];
const needs = (a, ...alternatives) => [['!' + a, ...alternatives]];
const needsAll = (a, ...each) => each.map(b => ['!' + a, b]);
const inDepth = (...rest) => DEPTH_PASSES.map(pass => ['!pass=' + pass, ...rest]);
const litOnly = name => [...needs(name, ...LIT), ...needs(name, ...COLOR)];
const colorOnly = name => needs(name, ...COLOR);
// Some instances or bones mirror a one-sided surface: the shader leaves out the side that culling cannot.
const mixedWinding = (name, other, skin) => [
  ...needs(name, 'instancing', skin),
  ...needsAll(name, '!' + other, '!doubleSided', '!billboard', '!screenSpace', '!gpuParticles')
];
/** WebGPURenderer3D.features(): when each flag is set. Each clause is a disjunction of literals. */
export const WGSL_CLAUSES = [
  // A depth pass reads normals and coordinates only for a vertex hook, a fragment hook it runs, or a cut-out map.
  ...inDepth('!normal', 'vertexHook', 'fragmentHook=discard'),
  ...inDepth('!uv', 'map', 'vertexHook', 'fragmentHook=discard'),
  ...inDepth('!map', 'alphaMask', 'alphaBlend', 'fragmentHook=discard'),
  ...needs('map', 'uv'),
  // A target counts where the draw reads its slot. Ground layers borrow the slots, and matcap reads the emissive one.
  ...needs('mapFromTarget', 'map', 'splat'),
  ...needs('normalFromTarget', 'normalMap'),
  // A target holds colours, never the BC5 blocks of a two-channel map.
  ...needsAll('normalTwoChannel', 'normalMap', '!normalFromTarget'),
  ...needs('metallicRoughnessFromTarget', 'metallicRoughnessMap', 'splat'),
  ...needs('occlusionFromTarget', 'occlusionMap', 'splat'),
  ...needs('emissiveFromTarget', 'emissiveMap', 'splat', 'shading=matcap'),
  ...colorOnly('emissiveFromTarget'),
  ...needs('lightFromTarget', 'lightMap', 'splat'),
  // Shadow maps draw both faces.
  ...mixedWinding('discardFar', 'discardNear', 'skinning'),
  ...mixedWinding('discardNear', 'discardFar', 'skinning'),
  ...needs('discardFar', '!pass=depth'),
  ...needs('discardNear', '!pass=depth'),
  // Baked crowds do without tangents, vertex colors and second coordinates, as both renderers draw them.
  ...needsAll('tangent', 'normalMap', '!skinInstancing'),
  ...needs('vertexColor', '!skinInstancing'),
  ...needsAll('skinInstancing', 'instancing', '!skinning'),
  ...needs('morphNormals', 'morph'),
  // GpuParticles3D draws the quad its constructor makes, which has no joints or weights, and the constructor gives
  // every particle a color.
  ...needsAll('gpuParticles', 'instancing', '!skinInstancing', '!skinning', 'instanceColor'),
  ...colorOnly('gpuParticles'),
  ...needs('instanceColor', 'instancing'),
  ...colorOnly('instanceColor'),
  ...needs('billboard', '!screenSpace'),
  ...litOnly('normalMap'),
  ...needs('normalMap', 'uv'),
  ...needsAll('metallicRoughnessMap', 'shading=standard', 'uv'),
  ...colorOnly('metallicRoughnessMap'),
  ...litOnly('occlusionMap'),
  ...needs('occlusionMap', 'uv', 'occlusionUv1'),
  ...colorOnly('emissiveMap'),
  ...needs('emissiveMap', '!shading=matcap'),
  ...needs('emissiveMap', 'uv', 'emissiveUv1'),
  ...litOnly('lightMap'),
  ...needs('lightMap', 'uv', 'lightUv1'),
  // The second coordinate set is bound when a map asks for it.
  ...needs('uv1', 'occlusionUv1', 'emissiveUv1', 'lightUv1'),
  ...needsAll('occlusionUv1', 'uv1', 'occlusionMap', '!skinInstancing'),
  ...needsAll('emissiveUv1', 'uv1', 'emissiveMap', '!skinInstancing'),
  ...needsAll('lightUv1', 'uv1', 'lightMap', '!skinInstancing'),
  ...needs('splat', 'uv'),
  ...colorOnly('splat'),
  // Material3D.splat: the layers take the slots of map, emissiveMap, occlusionMap, metallicRoughnessMap and lightMap,
  // "so leave those unset".
  ...needsAll('splat', '!map', '!emissiveMap', '!occlusionMap', '!metallicRoughnessMap', '!lightMap'),
  ...needs('reflectionMap', 'shading=standard'),
  ...colorOnly('reflectionMap'),
  ...needs('alphaMask', '!alphaBlend'),
  ...needs('premultipliedAlpha', 'alphaBlend'),
  ...colorOnly('premultipliedAlpha'),
  ...litOnly('receiveShadow'),
  ...litOnly('environment'),
  ...colorOnly('fog'),
  ...colorOnly('toneMapped'),
  ...colorOnly('softDepth'),
  ...needs('transmission', 'shading=standard'),
  ...colorOnly('transmission'),
  ...litOnly('normalHook'),
  // The geometry's own coordinates are carried on only for a hook that declares it reads them and runs for the pixels.
  ...needs('objectSpace', 'fragmentHook=plain', 'fragmentHook=discard', 'normalHook'),
  // A depth pass runs a fragment hook only when it discards; with a plain hook it is the variant without one.
  ...inDepth('!fragmentHook=plain')
];

const passSamples = pass => (pass === 'canvas' || pass === 'hdr-msaa' ? 4 : 1);
const passFormat = pass =>
  pass === 'target' ? 'rgba8unorm-srgb' : pass === 'hdr' || pass === 'hdr-msaa' ? 'rgba16float' : 'canvas';

/** Flags the renderer names only where they are set. */
const OPTIONAL_FLAGS = [
  'normalFromTarget',
  'normalTwoChannel',
  'metallicRoughnessFromTarget',
  'occlusionFromTarget',
  'emissiveFromTarget',
  'lightFromTarget',
  'discardFar',
  'discardNear'
];
/** The ShaderFeatures3D of a WGSL row, shaped as WebGPURenderer3D.features() makes it. */
export function wgslFeatures(row, hooks = { fragment: undefined, vertex: undefined, normal: undefined, key: '' }) {
  const depthOnly = DEPTH_PASSES.includes(row.pass),
    samples = passSamples(row.pass);
  const fragment =
    row.fragmentHook === 'none' ? undefined : (hooks.fragment ?? testHook('wgsl', row.fragmentHook, row.objectSpace));
  const vertex = row.vertexHook ? (hooks.vertex ?? TEST_HOOKS.wgsl.vertex) : undefined;
  const normal = row.normalHook ? (hooks.normal ?? testHook('wgsl', 'normal', row.objectSpace)) : undefined;
  const key = hooks.key || 'census-' + row.fragmentHook;
  const depthHook = depthOnly && fragment !== undefined && discards(fragment);
  const f = {
    shading: row.shading,
    depthOnly,
    normal: row.normal,
    uv: row.uv,
    tangent: row.tangent,
    vertexColor: row.vertexColor,
    skinning: row.skinning,
    morph: row.morph,
    morphNormals: row.morphNormals,
    skinInstancing: row.skinInstancing,
    splat: row.splat,
    gpuParticles: row.gpuParticles,
    softDepth: row.softDepth,
    instancing: row.instancing,
    instanceColor: row.instanceColor,
    billboard: row.billboard,
    screenSpace: row.screenSpace,
    map: row.map,
    mapFromTarget: row.mapFromTarget,
    ...Object.fromEntries(OPTIONAL_FLAGS.filter(name => row[name]).map(name => [name, true])),
    normalMap: row.normalMap,
    metallicRoughnessMap: row.metallicRoughnessMap,
    occlusionMap: row.occlusionMap,
    uv1: row.uv1,
    occlusionUv1: row.occlusionUv1,
    emissiveUv1: row.emissiveUv1,
    lightMap: row.lightMap,
    lightUv1: row.lightUv1,
    transmission: row.transmission,
    emissiveMap: row.emissiveMap,
    alphaMask: row.alphaMask,
    alphaBlend: row.alphaBlend,
    ...(!depthOnly && row.alphaMask && samples > 1 ? { alphaToCoverage: true } : {}),
    premultipliedAlpha: row.premultipliedAlpha,
    flatShading: row.flatShading,
    doubleSided: row.doubleSided,
    receiveShadow: row.receiveShadow,
    environment: row.environment,
    fog: row.fog,
    ...((!depthOnly || depthHook) && fragment !== undefined ? { customKey: key, customWgsl: fragment } : {}),
    ...(depthHook ? { depthHook: true } : {}),
    ...(vertex !== undefined ? { customKey: key, customVertexWgsl: vertex } : {}),
    ...(normal !== undefined && lit(row.shading) && !depthOnly
      ? {
          customKey: key,
          customNormalWgsl: normal,
          ...(hooks.normalRoughness ? { normalRoughness: true } : {})
        }
      : {}),
    ...(row.objectSpace ? { objectSpace: true } : {}),
    reflectionMap: row.reflectionMap,
    toneMapped: row.toneMapped,
    linearOutput: row.pass === 'target' || row.pass === 'hdr' || row.pass === 'hdr-msaa'
  };
  return f;
}

/** The surface attributes in record order: the flag that reads each, its shader location and its components. */
const SURFACE_SLOTS = [
  ['normal', 1, 3],
  ['uv', 2, 2],
  ['tangent', 3, 4],
  ['vertexColor', 4, 4],
  ['uv1', 7, 2]
];
const FLOAT_FORMATS = { 2: 'float32x2', 3: 'float32x3', 4: 'float32x4' };

/**
 * The vertex buffers WebGPURenderer3D binds for these features, as vertexInputs3D in webgpuPacking3D.ts makes them:
 * the positions alone; one surface stream that interleaves the normal, coordinates, tangent, colour and second
 * coordinates of the geometry; one skin stream of joints and weights; and one instance stream that interleaves each
 * instance's matrix, colour and baked animation. A buffer lists the attributes the features read, at their place in
 * the record. The census draws the fullest records a draw can meet: a geometry with every surface attribute and a
 * four-component colour, and instances with four-component colours wherever the pass may meet them, which is every
 * depth pass and every colour pass that reads them.
 */
export function wgslVertexBuffers(features) {
  const buffers = [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
  const surface = [];
  let words = 0;
  for (const [flag, location, components] of SURFACE_SLOTS) {
    if (features[flag])
      surface.push({ shaderLocation: location, offset: words * 4, format: FLOAT_FORMATS[components] });
    words += components;
  }
  if (surface.length > 0) buffers.push({ arrayStride: words * 4, attributes: surface });
  if (features.skinning || features.skinInstancing === true)
    buffers.push({
      arrayStride: 32,
      attributes: [
        { shaderLocation: 5, offset: 0, format: 'uint32x4' },
        { shaderLocation: 6, offset: 16, format: 'float32x4' }
      ]
    });
  if (features.instancing) {
    const colored = features.instanceColor || features.depthOnly,
      animated = features.skinInstancing === true;
    const attributes = [0, 1, 2, 3].map(column => ({
      shaderLocation: 8 + column,
      offset: column * 16,
      format: 'float32x4'
    }));
    if (features.instanceColor) attributes.push({ shaderLocation: 12, offset: 64, format: 'float32x4' });
    if (animated)
      for (let part = 0; part < 3; part++)
        attributes.push({ shaderLocation: 13 + part, offset: (colored ? 80 : 64) + part * 16, format: 'float32x4' });
    buffers.push({
      arrayStride: 64 + (colored ? 16 : 0) + (animated ? 48 : 0),
      stepMode: 'instance',
      attributes
    });
  }
  return buffers;
}

/**
 * The render pipeline WebGPURenderer3D.pipeline() makes for these features in this pass, as data. `passOutputs` are the
 * attachments of a pass that has more of them than the draw writes.
 */
export function wgslMaterialPipeline(features, pass, passOutputs = undefined) {
  const shadow = pass === 'depth',
    depthOnly = features.depthOnly;
  const buffers = wgslVertexBuffers(features);
  const blend = !depthOnly && features.alphaBlend ? (features.premultipliedAlpha ? 'premultiplied' : 'normal') : 'off';
  const blendState =
    blend === 'off'
      ? undefined
      : blend === 'premultiplied'
        ? {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
          }
        : {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
          };
  const mixed = features.discardFar === true || features.discardNear === true,
    needsFragment =
      !depthOnly ||
      mixed ||
      features.alphaMask ||
      features.alphaBlend ||
      features.depthHook === true ||
      features.extensions?.some(extension => extension.wgsl.depth !== undefined) === true;
  return {
    layout: extendedLayout(features, WEBGPU_LAYOUTS).name,
    vertex: { entryPoint: 'vertexMain', buffers },
    primitive: {
      topology: 'triangle-list',
      cullMode: shadow || mixed || features.doubleSided || features.billboard ? 'none' : 'back',
      frontFace: 'ccw'
    },
    depthStencil: {
      format: depthOnly ? 'depth32float' : 'depth24plus',
      depthWriteEnabled: shadow || !features.alphaBlend,
      depthCompare: 'less-equal',
      ...(shadow ? { depthBias: 2, depthBiasSlopeScale: 1.5 } : {})
    },
    multisample: {
      count: depthOnly ? 1 : passSamples(pass),
      ...(features.alphaToCoverage === true ? { alphaToCoverageEnabled: true } : {})
    },
    ...(needsFragment
      ? {
          fragment: {
            entryPoint: 'fragmentMain',
            targets: depthOnly
              ? []
              : [
                  { format: passFormat(pass), ...(blendState ? { blend: blendState } : {}) },
                  ...outputTargets(features, passOutputs)
                ]
          }
        }
      : {})
  };
}

// ---- The GLSL material space -------------------------------------------------------------------------------------

/** Material3D fields buildMaterialDefinesWebGL23D reads. */
const GLSL_MATERIAL_FLAGS = [
  'premultiplied',
  'map',
  'normalMap',
  'metallicRoughnessMap',
  'occlusionMap',
  'emissiveMap',
  'lightMap',
  'splat',
  'reflectionMap',
  'flatShading',
  'doubleSided',
  'materialFog',
  'materialToneMapped',
  'screenSpace',
  'billboard',
  'vertexHook',
  'normalHook',
  'objectSpace'
];
/** MATERIAL_VARIANT_WEBGL2_3D, the renderer's variant bits, under their own names. */
const GLSL_BITS = [
  'depthOnly',
  'normal',
  'tangent',
  'uv',
  'color',
  'skin',
  'morph',
  'morphNormals',
  'instancing',
  'instanceColor',
  'receiveShadow',
  'fog',
  'toneMapped',
  'environment',
  'points',
  'linearOutput',
  'mapFromTarget',
  'uv1',
  'occlusionSecond',
  'emissiveSecond',
  'lightSecond',
  'transmission',
  'skinInstancing',
  'gpuParticles',
  'softDepth',
  'alphaToCoverage',
  'discardFar',
  'discardNear',
  'normalTwoChannel'
];
export const GLSL_FACTORS = [
  { name: 'shading', values: SHADINGS },
  { name: 'alphaMode', values: ['opaque', 'mask', 'blend'] },
  ...GLSL_BITS.map(flag),
  ...GLSL_MATERIAL_FLAGS.map(flag),
  { name: 'fragmentHook', values: ['none', 'plain', 'discard'] }
];
/** WebGL2Renderer3D.meshProgramVariant() and the flags its callers pass: when each bit is set. */
export const GLSL_CLAUSES = [
  // A depth pass carries the depth bit alone besides the geometry's.
  ...[
    'receiveShadow',
    'fog',
    'toneMapped',
    'environment',
    'linearOutput',
    'softDepth',
    'transmission',
    'alphaToCoverage',
    'mapFromTarget',
    'occlusionSecond',
    'emissiveSecond',
    'lightSecond',
    'normalHook'
  ].map(name => ['!depthOnly', '!' + name]),
  ['!depthOnly', '!fragmentHook=plain'],
  ...needs('alphaToCoverage', 'alphaMode=mask'),
  ...needs('premultiplied', 'alphaMode=blend'),
  ...needs('tangent', '!skinInstancing'),
  ...needs('uv1', '!skinInstancing'),
  ...needs('color', '!skinInstancing'),
  ...needsAll('occlusionSecond', 'uv1', 'occlusionMap'),
  ...needsAll('emissiveSecond', 'uv1', 'emissiveMap'),
  ...needsAll('lightSecond', 'uv1', 'lightMap'),
  ...needsAll('mapFromTarget', 'uv', 'map'),
  ...needsAll('normalTwoChannel', 'normalMap', '!depthOnly'),
  ...mixedWinding('discardFar', 'discardNear', 'skin'),
  ...mixedWinding('discardNear', 'discardFar', 'skin'),
  ...needsAll('skinInstancing', 'instancing', '!skin'),
  ...needs('morphNormals', 'morph'),
  ...needs('instanceColor', 'instancing'),
  ...needsAll('gpuParticles', 'instancing', '!skinInstancing', '!skin', 'instanceColor'),
  ...needs('billboard', '!screenSpace'),
  ...needs('normalHook', ...LIT),
  // As on WebGPU: only a fragment or normal hook that runs in the pass and declares it is given the coordinates.
  ...needs('objectSpace', 'fragmentHook=plain', 'fragmentHook=discard', 'normalHook'),
  ...needsAll('splat', '!map', '!emissiveMap', '!occlusionMap', '!metallicRoughnessMap', '!lightMap')
];

/** The program WebGL2Renderer3D.programRequest() asks for: defines and sources, from a GLSL row. */
export function glslProgram(row, generators, material) {
  const { materialWebGL2, shaders3D } = generators;
  const bits = materialWebGL2.MATERIAL_VARIANT_WEBGL2_3D;
  let variant = 0;
  for (const name of GLSL_BITS) if (row[name]) variant |= bits[name];
  if (row.manyMorphs) variant |= bits.manyMorphs;
  const depthOnly = row.depthOnly;
  const defines = materialWebGL2.buildMaterialDefinesWebGL23D(material, variant, depthOnly);
  const shader = material.shader;
  // A fragment hook that discards runs in depth passes too; a normal hook only where a lit color pass shades.
  const custom = depthOnly ? (discards(shader?.glsl) ? shader?.glsl : undefined) : shader?.glsl,
    customVertex = shader?.glslVertex,
    customNormal = depthOnly || !lit(material.shading) ? undefined : shader?.glslNormal;
  if (custom !== undefined) defines.push('CUSTOM_FRAGMENT');
  if (customVertex !== undefined) defines.push('CUSTOM_VERTEX');
  if (customNormal !== undefined) {
    defines.push('CUSTOM_NORMAL');
    if (shader.normalRoughness) defines.push('NORMAL_ROUGHNESS');
  }
  if (shader?.objectSpace === true && (custom ?? customNormal) !== undefined) defines.push('OBJECT_SPACE');
  // The hooks find the shader's own textures declared before the first of them in each stage.
  const pictures = (custom ?? customVertex ?? customNormal) === undefined ? 0 : (row.customTextures ?? 0),
    declared = materialWebGL2.customTexturesGlsl3D(pictures);
  if (pictures > 0) defines.push('CUSTOM_TEXTURES ' + pictures);
  const sources =
    pictures === 0
      ? shaders3D.buildMaterialShader3D(defines, custom, customVertex, customNormal)
      : shaders3D.buildMaterialShader3D(
          defines,
          custom === undefined ? undefined : declared + custom,
          customVertex === undefined ? undefined : declared + customVertex,
          customNormal === undefined || custom !== undefined ? customNormal : declared + customNormal
        );
  return {
    variant,
    defines,
    key: defines.join(' ') + (shader && (custom ?? customVertex ?? customNormal) !== undefined ? '|' + shader.key : ''),
    ...sources
  };
}

/** A Material3D for a GLSL row, with the maps, alpha, sides and hooks the row names. */
function glslMaterial(row, world3d, texture) {
  const material = new world3d.Material3D(row.shading, {
    alphaMode: row.alphaMode,
    blending: row.premultiplied ? 'premultiplied' : 'normal'
  });
  for (const name of [
    'map',
    'normalMap',
    'metallicRoughnessMap',
    'occlusionMap',
    'emissiveMap',
    'lightMap',
    'reflectionMap'
  ])
    if (row[name]) material[name] = texture;
  if (row.splat)
    material.splat = { weights: texture, layers: [texture, texture, texture, texture], repeat: [1, 2, 3, 4] };
  material.flatShading = row.flatShading;
  material.side = row.doubleSided ? 'double' : 'front';
  material.fog = row.materialFog;
  material.toneMapped = row.materialToneMapped;
  material.screenSpace = row.screenSpace;
  material.billboard = row.billboard;
  material.vertexColors = row.color;
  // The renderer keeps the soft-depth and transmission bits only for materials that ask for them.
  material.softness = row.softDepth ? 1 : 0;
  material.transmission = row.transmission ? 1 : 0;
  const glsl = row.fragmentHook === 'none' ? undefined : testHook('glsl', row.fragmentHook, row.objectSpace);
  if (glsl !== undefined || row.vertexHook || row.normalHook)
    material.shader = world3d.createCustomShader3D({
      key: 'census-' + row.fragmentHook,
      ...(glsl === undefined ? {} : { glsl }),
      ...(row.vertexHook ? { glslVertex: TEST_HOOKS.glsl.vertex } : {}),
      ...(row.normalHook ? { glslNormal: testHook('glsl', 'normal', row.objectSpace) } : {}),
      objectSpace: row.objectSpace
    });
  return material;
}

// ---- WebGPU layouts the census builds, as the engine builds them ----------------------------------------------------

const VERTEX = 1,
  FRAGMENT = 2;
const materialEntries = [
  { binding: 0, visibility: VERTEX | FRAGMENT, buffer: {} },
  ...Array.from({ length: 7 }, (_, i) => [
    { binding: 1 + i * 2, visibility: FRAGMENT, texture: {} },
    { binding: 2 + i * 2, visibility: FRAGMENT, sampler: {} }
  ]).flat()
];
const objectEntries = [
  { binding: 0, visibility: VERTEX | FRAGMENT, buffer: { hasDynamicOffset: true, minBindingSize: 256 } }
];
const skinEntries = [
  { binding: 0, visibility: VERTEX, buffer: { type: 'read-only-storage' } },
  { binding: 1, visibility: VERTEX, buffer: { type: 'read-only-storage' } }
];
const postEntries = [
  { binding: 0, visibility: FRAGMENT, buffer: {} },
  { binding: 1, visibility: FRAGMENT, texture: {} },
  { binding: 2, visibility: FRAGMENT, sampler: {} },
  { binding: 3, visibility: FRAGMENT, texture: {} },
  { binding: 4, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
  { binding: 5, visibility: FRAGMENT, texture: {} },
  { binding: 6, visibility: FRAGMENT, texture: {} }
];
const exposureEntry = { binding: 7, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } };
const gradeEntries = first => [
  { binding: first, visibility: FRAGMENT, texture: { viewDimension: '3d' } },
  { binding: first + 1, visibility: FRAGMENT, sampler: {} }
];
/** Bind group layouts by name: WebGPURenderer3D.build(), PostChainWebGPU3D and the sky and depth-resolve passes. */
const TEMPORAL = [
  { binding: 0, visibility: FRAGMENT, buffer: {} },
  { binding: 1, visibility: FRAGMENT, texture: {} },
  { binding: 2, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
  { binding: 3, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
  { binding: 4, visibility: FRAGMENT, texture: {} },
  { binding: 5, visibility: FRAGMENT, texture: { sampleType: 'uint' } },
  { binding: 6, visibility: FRAGMENT, sampler: {} },
  { binding: 7, visibility: FRAGMENT, sampler: { type: 'non-filtering' } }
];
const SHARPEN = [
  { binding: 0, visibility: FRAGMENT, buffer: {} },
  { binding: 1, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } }
];
export const WEBGPU_LAYOUTS = Object.freeze({
  'world3d-color': [
    [
      { binding: 0, visibility: VERTEX | FRAGMENT, buffer: {} },
      { binding: 1, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
      { binding: 2, visibility: FRAGMENT, sampler: { type: 'comparison' } },
      { binding: 3, visibility: FRAGMENT, texture: { viewDimension: 'cube' } },
      { binding: 4, visibility: FRAGMENT, sampler: {} },
      { binding: 5, visibility: FRAGMENT, texture: {} },
      { binding: 6, visibility: FRAGMENT, sampler: {} },
      { binding: 7, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
      { binding: 8, visibility: FRAGMENT, buffer: { type: 'read-only-storage' } }
    ],
    materialEntries,
    objectEntries,
    skinEntries
  ],
  'world3d-depth': [
    [{ binding: 0, visibility: VERTEX | FRAGMENT, buffer: {} }],
    materialEntries,
    objectEntries,
    skinEntries
  ],
  'world3d-post': [postEntries],
  // With what effects put into the composite after them, as TEST_HOOKS declares it.
  'world3d-post-exposure': [[...postEntries, exposureEntry]],
  'world3d-post-grade': [[...postEntries, ...gradeEntries(7)]],
  'world3d-post-exposure-grade': [[...postEntries, exposureEntry, ...gradeEntries(8)]],
  // postGraphWebGPU3D.ts: a pass of postProcess.passes.
  'world3d-post-pass': [
    [
      { binding: 0, visibility: FRAGMENT, buffer: {} },
      { binding: 1, visibility: FRAGMENT, texture: {} },
      { binding: 2, visibility: FRAGMENT, sampler: {} },
      { binding: 3, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
      { binding: 4, visibility: FRAGMENT, texture: {} },
      { binding: 5, visibility: FRAGMENT, texture: {} },
      { binding: 6, visibility: FRAGMENT, texture: {} },
      { binding: 7, visibility: FRAGMENT, texture: {} },
      { binding: 8, visibility: FRAGMENT, sampler: {} }
    ]
  ],
  // The same for one that calls postData().
  'world3d-post-pass-data': [
    [
      { binding: 0, visibility: FRAGMENT, buffer: {} },
      { binding: 1, visibility: FRAGMENT, texture: {} },
      { binding: 2, visibility: FRAGMENT, sampler: {} },
      { binding: 3, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
      { binding: 4, visibility: FRAGMENT, texture: {} },
      { binding: 5, visibility: FRAGMENT, texture: {} },
      { binding: 6, visibility: FRAGMENT, texture: {} },
      { binding: 7, visibility: FRAGMENT, texture: {} },
      { binding: 8, visibility: FRAGMENT, sampler: {} },
      { binding: 9, visibility: FRAGMENT, buffer: {} }
    ]
  ],
  // temporalEffect3D.ts: gathering the frames, and sharpening what they gave. The second of each also reads alpha.
  'world3d-post-temporal': [TEMPORAL],
  'world3d-post-temporal-alpha': [[...TEMPORAL, { binding: 8, visibility: FRAGMENT, texture: {} }]],
  'world3d-post-sharpen': [SHARPEN],
  'world3d-post-sharpen-alpha': [
    [...SHARPEN, { binding: 2, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } }]
  ],
  'world3d-post-depth': [[{ binding: 0, visibility: FRAGMENT, texture: { sampleType: 'depth' } }]],
  'world3d-sky': [
    [
      { binding: 0, visibility: VERTEX | FRAGMENT, buffer: {} },
      { binding: 1, visibility: FRAGMENT, texture: { viewDimension: 'cube' } },
      { binding: 2, visibility: FRAGMENT, sampler: {} }
    ]
  ],
  'world3d-depth-resolve': [
    [{ binding: 0, visibility: FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }]
  ]
});

// ---- Enumeration --------------------------------------------------------------------------------------------------

const rowFlags = row => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== false));

/**
 * Every variant, for both backends. `generators` is what sources.mjs loads. Returns
 * { webgpu: [{ id, group, how, flags, code, pipelines }], webgl2: [{ id, group, how, flags, vertex, fragment }],
 *   design: { wgsl, glsl }, layouts } with the coverage each design reached and every bind group layout by name.
 */
export function enumerateShaderVariants(generators) {
  const webgpu = [],
    webgl2 = [];
  const moduleIds = new Map(),
    programIds = new Map();
  const addModule = (group, id, how, flags, code, pipelines) => {
    const known = moduleIds.get(code);
    if (known) {
      // The same module: realize its pipelines too, once each.
      for (const pipeline of pipelines)
        if (!known.pipelines.some(other => JSON.stringify(other) === JSON.stringify(pipeline)))
          known.pipelines.push(pipeline);
      known.also.push(id);
      return;
    }
    const variant = { id, group, how, flags, code, pipelines: [...pipelines], also: [] };
    moduleIds.set(code, variant);
    webgpu.push(variant);
  };
  const addProgram = (group, id, how, flags, vertex, fragment) => {
    const key = JSON.stringify([vertex, fragment]);
    const known = programIds.get(key);
    if (known) {
      known.also.push(id);
      return;
    }
    const variant = { id, group, how, flags, vertex, fragment, also: [] };
    programIds.set(key, variant);
    webgl2.push(variant);
  };
  const g = generators;

  // World3D materials on WebGPU.
  const wgslSpace = createSpace(WGSL_FACTORS, WGSL_CLAUSES);
  const wgslDesign = coveringDesign(wgslSpace, {
    maximal: SHADINGS.flatMap(shading => ['canvas', 'hdr-msaa', 'target', 'depth'].map(pass => ({ shading, pass })))
  });
  const layouts = { ...WEBGPU_LAYOUTS };
  const wgslRow = (row, how, name, hooks, adds) => {
    const features = adds ? withAdditions(g.wgsl3D, wgslFeatures(row, hooks), adds, row.uv) : wgslFeatures(row, hooks),
      { name: layout, groups } = extendedLayout(features, WEBGPU_LAYOUTS);
    if (groups) layouts[layout] = groups;
    addModule(
      'world3d-material',
      'material/' + name,
      how,
      { ...rowFlags(row), featureKey: g.wgsl3D.shaderFeatureKey3D(features) },
      g.wgsl3D.buildMaterialWgsl3D(features),
      [wgslMaterialPipeline(features, row.pass, adds?.passOutputs)]
    );
  };
  wgslDesign.rows.forEach(({ how, why, row }, index) =>
    wgslRow(row, how + ': ' + why, String(index).padStart(3, '0') + '-' + how)
  );

  // World3D materials on WebGL2.
  const texture = g.world3d.createSolidTexture3D(128, 128, 255, 255);
  const glslSpace = createSpace(GLSL_FACTORS, GLSL_CLAUSES);
  const glslDesign = coveringDesign(glslSpace, {
    maximal: SHADINGS.flatMap(shading => [
      { shading, depthOnly: false, alphaMode: 'mask' },
      { shading, depthOnly: false, alphaMode: 'blend' },
      { shading, depthOnly: true, alphaMode: 'mask' }
    ])
  });
  glslDesign.rows.forEach(({ how, why, row }, index) => {
    const program = glslProgram(row, g, glslMaterial(row, g.world3d, texture));
    addProgram(
      'world3d-material',
      'material/' + String(index).padStart(3, '0') + '-' + how,
      how + ': ' + why,
      { ...rowFlags(row), defines: program.defines },
      program.vertex,
      program.fragment
    );
  });

  // Materials the engine makes with shader hooks: water, volumetric fog, procedural surfaces, jelly and rocks.
  for (const profile of hookProfiles(g.world3d)) {
    const m = profile.material,
      shader = m.shader;
    const fragmentHook = shader?.wgsl === undefined ? 'none' : discards(shader.wgsl) ? 'discard' : 'plain';
    const base = {
      shading: m.shading,
      alphaMask: m.alphaMode === 'mask',
      alphaBlend: m.alphaMode === 'blend',
      premultipliedAlpha: m.alphaMode === 'blend' && m.blending === 'premultiplied',
      doubleSided: m.side === 'double',
      flatShading: m.flatShading,
      transmission: m.shading === 'standard' && m.transmission > 0,
      softDepth: m.softness > 0,
      fragmentHook,
      vertexHook: shader?.wgslVertex !== undefined,
      normalHook: shader?.wgslNormal !== undefined && lit(m.shading),
      objectSpace: shader?.objectSpace === true,
      normal: true,
      uv: true,
      ...(m.fog ? {} : { fog: false }),
      ...(m.toneMapped ? {} : { toneMapped: false })
    };
    const fixed = [
      'alphaMask',
      'alphaBlend',
      'premultipliedAlpha',
      'doubleSided',
      'flatShading',
      'transmission',
      'softDepth',
      'vertexHook',
      'normalHook',
      'objectSpace',
      'map',
      'mapFromTarget',
      'normalMap',
      'metallicRoughnessMap',
      'occlusionMap',
      'emissiveMap',
      'lightMap',
      'splat',
      'reflectionMap',
      'billboard',
      'screenSpace',
      ...(m.fog ? [] : ['fog']),
      ...(m.toneMapped ? [] : ['toneMapped'])
    ];
    const hooks = {
      fragment: shader?.wgsl,
      vertex: shader?.wgslVertex,
      normal: shader?.wgslNormal,
      normalRoughness: shader?.normalRoughness,
      key: shader?.key
    };
    // The ordinary pass matches the prototype. The maximal pass still exercises a mesh with UVs and tangents.
    const color = profile.vertexColorsOnly ? { ...base, uv: false, vertexColor: true } : base;
    const rows = [
      ['color', completeRow(wgslSpace, { ...color, pass: 'canvas' })],
      ['maximal', completeRow(wgslSpace, { ...base, pass: 'hdr-msaa' }, { maximal: true, fixed })],
      ...(base.vertexHook || fragmentHook === 'discard'
        ? [
            [
              'depth',
              completeRow(wgslSpace, {
                shading: m.shading,
                pass: 'depth',
                vertexHook: base.vertexHook,
                fragmentHook: fragmentHook === 'discard' ? 'discard' : 'none',
                alphaMask: base.alphaMask,
                alphaBlend: base.alphaBlend
              })
            ]
          ]
        : [])
    ];
    for (const [kind, row] of rows) {
      if (!row) throw new Error('The profile ' + profile.id + ' ' + kind + ' row is refused by the WGSL clauses');
      wgslRow(row, 'profile: ' + profile.id + ' ' + kind, 'profile-' + profile.id + '-' + kind, hooks);
    }
    // The same material on WebGL2, with the bits the renderer gives an ordinary lit draw, a rich one and a depth pass.
    const V = g.materialWebGL2.MATERIAL_VARIANT_WEBGL2_3D;
    const frame = V.fog | V.toneMapped | (m.softness > 0 ? V.softDepth : 0) | (m.transmission > 0 ? V.transmission : 0);
    for (const [kind, variant] of [
      ['color', V.normal | (profile.vertexColorsOnly ? V.color : V.uv) | frame],
      [
        'maximal',
        V.normal |
          V.uv |
          V.tangent |
          V.color |
          V.morph |
          V.morphNormals |
          V.receiveShadow |
          V.environment |
          V.linearOutput |
          frame |
          (m.alphaMode === 'mask' ? V.alphaToCoverage : 0)
      ],
      ['depth', V.depthOnly | V.normal | V.uv]
    ]) {
      const program = glslProgram(Object.fromEntries(GLSL_BITS.map(name => [name, (variant & V[name]) !== 0])), g, m);
      addProgram(
        'world3d-material',
        'material/profile-' + profile.id + '-' + kind,
        'profile: ' + profile.id + ' ' + kind,
        { profile: profile.id, pass: kind, defines: program.defines },
        program.vertex,
        program.fragment
      );
    }
  }

  // What the engine adds to an ordinary draw, and the textures of a custom shader.
  for (const { id, flags, adds, maximal } of extensionRows(g)) {
    const textured = adds.customTextures && flags.fragmentHook ? textureHooks(adds.customTextures) : undefined;
    // Every hook of these rows is given, so none may be added to them; nor a surface seen through, which writes none.
    const fixed = ['fragmentHook', 'vertexHook', 'normalHook', 'objectSpace', 'transmission', 'screenSpace'];
    if (adds.outputs) fixed.push('alphaBlend', 'premultipliedAlpha', 'gpuParticles');
    const row = completeRow(wgslSpace, flags, { maximal, fixed });
    if (!row) throw new Error('The extension row ' + id + ' is refused by the WGSL clauses');
    wgslRow(
      row,
      'extension: ' + id,
      'extension-' + id,
      textured && {
        fragment: textured.wgsl,
        vertex: textured.wgslVertex,
        normal: textured.wgslNormal,
        key: textured.key
      },
      adds
    );
  }
  for (const { id, material, packed } of textureMaterials(g.world3d))
    for (const [kind, flags] of [
      ['color', ['normal', 'uv', 'toneMapped']],
      ['maximal', ['normal', 'uv', 'tangent', 'color', 'morph', 'receiveShadow', 'environment', 'fog', 'toneMapped']],
      ['depth', ['depthOnly', 'normal', 'uv']]
    ]) {
      const program = glslProgram(
        { ...Object.fromEntries(flags.map(name => [name, true])), customTextures: packed },
        g,
        material
      );
      addProgram(
        'world3d-material',
        'material/extension-' + id + '-' + kind,
        'extension: ' + id + ' ' + kind,
        { pass: kind, defines: program.defines },
        program.vertex,
        program.fragment
      );
    }

  // Meshes that asked to blend more than eight morph targets at once.
  for (const [kind, flags] of [
    ['color', ['normal', 'uv', 'morph']],
    ['maximal', ['normal', 'uv', 'tangent', 'skin', 'morph', 'morphNormals', 'receiveShadow', 'environment', 'fog']],
    ['depth', ['depthOnly', 'morph', 'skin']]
  ]) {
    const program = glslProgram(
      Object.fromEntries([...flags, 'manyMorphs'].map(name => [name, true])),
      g,
      new g.world3d.Material3D('standard')
    );
    addProgram(
      'world3d-material',
      'material/extension-morphs-' + kind,
      'extension: morphs ' + kind,
      { pass: kind, defines: program.defines },
      program.vertex,
      program.fragment
    );
  }

  // A mass of instances: the program of an instanced draw, made to read rows of its own.
  for (const { id, material, kind, flags, fading, impostor } of massPrograms(g.world3d)) {
    const row = Object.fromEntries([...flags, 'instancing', 'instanceColor'].map(name => [name, true])),
      program = glslProgram(row, g, material),
      { vertex, fragment } = g.materialWebGL2.massSources3D(program, fading, impostor);
    addProgram(
      'world3d-material',
      'material/mass-' + id,
      'mass: ' + id,
      { pass: kind, fading, impostor, defines: program.defines },
      vertex,
      fragment
    );
  }

  // World3D post-processing, sky, mipmaps and depth resolve on WebGPU.
  const post = g.post3D,
    wgsl = g.wgsl3D;
  const postPipeline = (format, additive = false) => ({
    layout: 'world3d-post',
    vertex: { entryPoint: 'vertexMain' },
    fragment: {
      entryPoint: 'fragmentMain',
      targets: [
        {
          format,
          ...(additive
            ? {
                blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }
              }
            : {})
        }
      ]
    },
    primitive: { topology: 'triangle-list' }
  });
  const outputs = ['canvas', 'rgba8unorm-srgb', 'rgba8unorm', 'rgba16float'];
  // The chain puts the vertex stage in front of what an effect draws with.
  const ownStage = fragment => post.POST_VERTEX_WGSL_3D + fragment;
  // The steps of a chain with passes, effects or renderScale. A list pass draws a surface of the chain or the output.
  addModule('world3d-post', 'post/upscale', 'whole', { pass: 'upscale' }, post.POST_UPSCALE_WGSL_3D, [
    postPipeline('rgba16float')
  ]);
  addModule(
    'world3d-post',
    'post/copy',
    'whole',
    { pass: 'copy' },
    post.POST_COPY_WGSL_3D,
    outputs.map(format => postPipeline(format))
  );
  // Into a depth attachment of the chain, and into the image soft surfaces read.
  addModule(
    'world3d-post',
    'post/depth-copy',
    'whole',
    { pass: 'depth-copy' },
    post.POST_DEPTH_COPY_WGSL_3D,
    ['depth24plus', 'depth32float'].map(format => ({
      layout: 'world3d-post-depth',
      vertex: { entryPoint: 'vertexMain' },
      fragment: { entryPoint: 'fragmentMain', targets: [] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format, depthWriteEnabled: true, depthCompare: 'always' }
    }))
  );
  addModule(
    'world3d-post',
    'post/pass',
    'whole',
    { pass: 'list' },
    post.postPassWgsl3D(TEST_HOOKS.wgsl.postPass),
    outputs.map(format => ({ ...postPipeline(format), layout: 'world3d-post-pass' }))
  );
  addModule(
    'world3d-post',
    'post/pass-data',
    'whole',
    { pass: 'list', data: true },
    post.postPassWgsl3D(TEST_HOOKS.wgsl.postPassData, true),
    outputs.map(format => ({ ...postPipeline(format), layout: 'world3d-post-pass-data' }))
  );
  // An effect is known once a game has made its settings.
  g.atmosphere.createTemporalAA3D();
  g.atmosphere.createScreenReflections3D();
  g.atmosphere.createMotionBlur3D();
  g.atmosphere.createAutoExposure3D();
  g.atmosphere.createColorLut3D({ size: 2, data: new Float32Array(24) });
  // Every program an effect of the chain draws with: what it asks for when it is warmed up, in a scene without an
  // indirect light and in one with it, and in one that something behind it shows through.
  const effects = post.POST_EFFECTS_3D.map(make => make()),
    asked = new Set();
  for (const effect of effects)
    for (const [probes, seeThrough] of [
      [false, false],
      [true, false],
      [false, true]
    ])
      effect.warm?.({
        device: { createBindGroupLayout: descriptor => descriptor, createSampler: () => ({}) },
        settings: g.world3d.createPostProcessSettings3D?.() ?? {},
        format: 'rgba16float',
        probes,
        seeThrough,
        pipeline(name, source, layout, format, blend) {
          const id = 'post/' + effect.key + '/' + name;
          if (asked.has(id)) return;
          asked.add(id);
          layouts[id] = [layout.entries];
          addModule('world3d-post', id, 'whole', { pass: id }, post.POST_VERTEX_WGSL_3D + source, [
            {
              layout: id,
              vertex: { entryPoint: 'vertexMain' },
              fragment: {
                entryPoint: 'fragmentMain',
                targets: [format].flat().map(format => ({ format, ...(blend ? { blend } : {}) }))
              },
              primitive: { topology: 'triangle-list' }
            }
          ]);
        }
      });
  // What effects put into the last pass, alone and together; bloom reads the exposure as well.
  const partAt = place => effects.map(effect => effect.composite).find(part => part?.place === place);
  const partSets = [
    { exposure: partAt('exposure') },
    { grade: partAt('grade') },
    { exposure: partAt('exposure'), grade: partAt('grade') }
  ].map(({ exposure, grade }) => {
    const parts = [exposure, grade].filter(Boolean),
      name = parts.map(part => part.key).join('+');
    let first = WEBGPU_LAYOUTS['world3d-post'][0].length;
    layouts['world3d-post+' + name] = [
      [
        ...WEBGPU_LAYOUTS['world3d-post'][0],
        ...parts
          .flatMap(part => part.bindings)
          .map((entry, i) => ({ ...entry, binding: first + i, visibility: FRAGMENT }))
      ]
    ];
    const sources = parts.map(part => {
      const source = part.wgsl(first);
      first += part.bindings.length;
      return source;
    });
    return {
      name,
      exposure,
      grade,
      wgsl: [exposure ? sources[0] : undefined, grade ? sources.at(-1) : undefined],
      glsl: [exposure?.webgl2?.glsl, grade?.webgl2?.glsl]
    };
  });
  for (const { name, exposure, grade, wgsl } of partSets) {
    const drawn = format => ({ ...postPipeline(format), layout: 'world3d-post+' + name });
    for (const custom of [undefined, TEST_HOOKS.wgsl.post])
      addModule(
        'world3d-post',
        'post/composite+' + name + (custom ? '-custom' : ''),
        'whole',
        { pass: 'composite', parts: name, custom: custom ? 'custom' : 'none' },
        post.postCompositeWgsl3D(custom, ...wgsl),
        outputs.map(drawn)
      );
    if (exposure && !grade)
      addModule(
        'world3d-post',
        'post/down+' + name,
        'whole',
        { pass: 'down', parts: name },
        post.postDownWgsl3D(wgsl[0]),
        [drawn('rgba16float')]
      );
  }
  for (const [suffix, resolve, sharpen, formats] of [
    ['', post.TEMPORAL_RESOLVE_WGSL_3D, post.TEMPORAL_SHARPEN_WGSL_3D, ['rgba16float', 'rg32uint']],
    [
      '-alpha',
      post.TEMPORAL_RESOLVE_ALPHA_WGSL_3D,
      post.TEMPORAL_SHARPEN_ALPHA_WGSL_3D,
      ['rgba16float', 'rg32uint', 'r16float']
    ]
  ]) {
    const flags = { pass: 'temporal', ...(suffix ? { alpha: true } : {}) };
    addModule('world3d-post', 'post/temporal-resolve' + suffix, 'whole', flags, ownStage(resolve), [
      {
        ...postPipeline('rgba16float'),
        layout: 'world3d-post-temporal' + suffix,
        fragment: { entryPoint: 'fragmentMain', targets: formats.map(format => ({ format })) }
      }
    ]);
    addModule('world3d-post', 'post/temporal-sharpen' + suffix, 'whole', flags, ownStage(sharpen), [
      { ...postPipeline('rgba16float'), layout: 'world3d-post-sharpen' + suffix }
    ]);
  }
  addModule('world3d-post', 'post/ssao', 'whole', { pass: 'ssao' }, post.POST_SSAO_WGSL_3D, [
    postPipeline('rgba8unorm')
  ]);
  addModule('world3d-post', 'post/dof', 'whole', { pass: 'dof' }, post.POST_DOF_WGSL_3D, [postPipeline('rgba16float')]);
  addModule('world3d-post', 'post/down', 'whole', { pass: 'down' }, post.POST_DOWN_WGSL_3D, [
    postPipeline('rgba16float')
  ]);
  addModule('world3d-post', 'post/up', 'whole', { pass: 'up' }, post.POST_UP_WGSL_3D, [
    postPipeline('rgba16float', true)
  ]);
  addModule(
    'world3d-post',
    'post/fxaa',
    'whole',
    { pass: 'fxaa' },
    post.POST_FXAA_WGSL_3D,
    outputs.map(format => postPipeline(format))
  );
  const atmospheres = [g.atmosphere.createAtmosphere3D(), g.atmosphere.createAtmosphere3D({ skyFog: 0.5 })];
  for (const [name, hook] of [
    ['none', undefined],
    ['custom', TEST_HOOKS.wgsl.post],
    ...atmospheres.map(atmosphere => [atmosphere.post.key, atmosphere.post.wgsl])
  ])
    addModule(
      'world3d-post',
      'post/composite-' + name,
      'whole',
      { pass: 'composite', custom: name },
      post.postCompositeWgsl3D(hook),
      outputs.map(format => postPipeline(format))
    );
  // The composite with the parts of effects, alone and together, beside a hook and without.
  const { exposure, grade } = TEST_HOOKS.wgsl;
  addModule(
    'world3d-post',
    'post/down-exposure',
    'whole',
    { pass: 'down', parts: 'exposure' },
    post.postDownWgsl3D(exposure),
    [{ ...postPipeline('rgba16float'), layout: 'world3d-post-exposure' }]
  );
  for (const [parts, ...sources] of [
    ['exposure', exposure, undefined],
    ['grade', undefined, grade(7)],
    ['exposure-grade', exposure, grade(8)]
  ])
    for (const [name, hook] of [
      ['none', undefined],
      ['custom', TEST_HOOKS.wgsl.post]
    ])
      addModule(
        'world3d-post',
        'post/composite-' + name + '-' + parts,
        'whole',
        { pass: 'composite', custom: name, parts },
        post.postCompositeWgsl3D(hook, ...sources),
        outputs.map(format => ({ ...postPipeline(format), layout: 'world3d-post-' + parts }))
      );
  for (const [name, hook] of [
    ['none', undefined],
    ['custom', TEST_HOOKS.wgsl.post],
    ...atmospheres.map(atmosphere => [atmosphere.post.key, atmosphere.post.wgsl])
  ])
    addModule(
      'world3d-post',
      'post/settle-' + name,
      'whole',
      { pass: 'settle', custom: name },
      post.postSettleWgsl3D(hook),
      [postPipeline('rgba16float')]
    );
  addModule(
    'world3d-sky',
    'sky/skybox',
    'whole',
    { pass: 'skybox' },
    wgsl.SKYBOX_WGSL_3D,
    COLOR_PASSES.map(pass => ({
      layout: 'world3d-sky',
      vertex: { entryPoint: 'vertexMain' },
      fragment: { entryPoint: 'fragmentMain', targets: [{ format: passFormat(pass) }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
      multisample: { count: passSamples(pass) }
    }))
  );
  addModule(
    'world3d-sky',
    'sky/mipmap',
    'whole',
    { pass: 'mipmap' },
    wgsl.MIPMAP_WGSL_3D,
    ['rgba8unorm', 'rgba8unorm-srgb', 'rgba16float'].map(format => ({
      layout: 'auto',
      vertex: { entryPoint: 'vertexMain' },
      fragment: { entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' }
    }))
  );
  addModule('world3d-sky', 'sky/depth-resolve', 'whole', { pass: 'depth-resolve' }, wgsl.DEPTH_RESOLVE_WGSL_3D, [
    {
      layout: 'world3d-depth-resolve',
      vertex: { entryPoint: 'vertexMain' },
      fragment: { entryPoint: 'fragmentMain', targets: [] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'always' }
    }
  ]);

  // World3D post-processing and sky on WebGL2.
  for (const [name, fragment] of [
    ['ssao', post.POST_SSAO_GLSL_3D],
    ['down', post.POST_DOWN_GLSL_3D],
    ['up', post.POST_UP_GLSL_3D],
    ['dof', post.POST_DOF_GLSL_3D],
    ['fxaa', post.POST_FXAA_GLSL_3D],
    ['upscale', post.POST_UPSCALE_GLSL_3D],
    ['copy', post.POST_COPY_GLSL_3D],
    ['depth-copy', post.POST_DEPTH_COPY_GLSL_3D],
    ['pass', post.postPassGlsl3D(TEST_HOOKS.glsl.postPass)],
    ['pass-data', post.postPassGlsl3D(TEST_HOOKS.glsl.postPassData, true)],
    ['exposure-meter', post.EXPOSURE_METER_GLSL_3D],
    ['exposure-reduce', post.EXPOSURE_REDUCE_GLSL_3D],
    ['exposure-adapt', post.EXPOSURE_ADAPT_GLSL_3D],
    ['down+auto', post.postDownGlsl3D(partAt('exposure').webgl2.glsl)],
    ...partSets.flatMap(({ name, glsl }) => [
      ['composite+' + name, post.postCompositeGlsl3D(undefined, ...glsl)],
      ['composite+' + name + '-custom', post.postCompositeGlsl3D(TEST_HOOKS.glsl.post, ...glsl)]
    ])
  ])
    addProgram('world3d-post', 'post/' + name, 'whole', { pass: name }, post.POST_VERTEX_GLSL_3D, fragment);
  for (const [name, hook] of [
    ['none', undefined],
    ['custom', TEST_HOOKS.glsl.post],
    ...atmospheres.map(atmosphere => [atmosphere.post.key, atmosphere.post.glsl])
  ])
    addProgram(
      'world3d-post',
      'post/composite-' + name,
      'whole',
      { pass: 'composite', custom: name },
      post.POST_VERTEX_GLSL_3D,
      post.postCompositeGlsl3D(hook)
    );
  for (const [name, hook] of [
    ['none', undefined],
    ['custom', TEST_HOOKS.glsl.post],
    ...atmospheres.map(atmosphere => [atmosphere.post.key, atmosphere.post.glsl])
  ])
    addProgram(
      'world3d-post',
      'post/settle-' + name,
      'whole',
      { pass: 'settle', custom: name },
      post.POST_VERTEX_GLSL_3D,
      post.postSettleGlsl3D(hook)
    );
  addProgram(
    'world3d-sky',
    'sky/skybox',
    'whole',
    { pass: 'skybox' },
    g.shaders3D.SKYBOX_SHADER_3D.vertex,
    g.shaders3D.SKYBOX_SHADER_3D.fragment
  );

  // The shared 2D passes of the WebGPU Host: every kind, blend, colour space and repeat; resolves; effects; layers.
  const capture = make => {
    let code, descriptor;
    make(
      d => {
        code = d.code;
        return { census: 'module' };
      },
      d => {
        descriptor = d;
        return undefined;
      }
    );
    const { vertex, fragment, ...rest } = descriptor;
    const { module: _vertexModule, ...vertexRest } = vertex;
    const { module: _fragmentModule, ...fragmentRest } = fragment;
    return { code, pipeline: JSON.parse(JSON.stringify({ ...rest, vertex: vertexRest, fragment: fragmentRest })) };
  };
  const pass = g.sharedPass;
  for (const kind of pass.SHARED_PIPELINE_KINDS)
    for (const srgb of [false, true])
      for (const repeat of kind === 'solid' ? [false] : [false, true])
        for (const blend of pass.SHARED_BLENDS) {
          const made = capture((s, p) => pass.createSharedWebGPUPipeline(s, p, kind, blend, srgb, repeat));
          addModule(
            'shared2d-pass',
            'shared2d/' + kind + (srgb ? '-coded' : '-linear') + (repeat ? '-repeat' : '') + '/' + blend,
            'whole',
            { kind, blend, coded: srgb, repeat },
            made.code,
            [made.pipeline]
          );
        }
  for (const format of ['rgba8unorm', 'bgra8unorm'])
    for (const opaque of [false, true])
      for (const srgb of [false, true]) {
        const made = capture((s, p) => g.sharedResolve.createSharedResolvePipeline(s, p, format, opaque, srgb));
        addModule(
          'shared2d-resolve',
          'shared2d/resolve-' + format + (opaque ? '-opaque' : '-premultiplied') + (srgb ? '-coded' : '-linear'),
          'whole',
          { format, opaque, coded: srgb },
          made.code,
          [made.pipeline]
        );
      }
  for (const mode of g.sharedEffects.EFFECT_PASSES)
    for (const srgb of [false, true]) {
      const made = capture((s, p) => g.sharedEffects.createSharedEffectPipeline(s, p, mode, srgb));
      addModule(
        'shared2d-effect',
        'shared2d/effect-' + mode + (srgb ? '-coded' : '-linear'),
        'whole',
        { mode, coded: srgb },
        made.code,
        [made.pipeline]
      );
    }
  for (const effect of [false, true])
    for (const srgb of [false, true]) {
      const made = capture((s, p) => g.sharedResolve.createSharedWebGPULayerPipeline(s, p, effect, srgb));
      addModule(
        'shared2d-layer',
        'shared2d/layer' + (effect ? '-effect' : '') + (srgb ? '-coded' : '-linear'),
        'whole',
        { effect, coded: srgb },
        made.code,
        [made.pipeline]
      );
    }

  // The shared 2D programs of the WebGL2 Host: the pairs WebGL2Host links, for every option that selects a source.
  const gl = g.sharedWebGL2;
  for (const [sampling, fragment] of [
    ['texel', gl.sampledFragmentSource],
    ['hardware', gl.hardwareSampledFragmentSource]
  ])
    for (const paged of [false, true])
      for (const srgb of [false, true])
        for (const repeat of [false, true])
          addProgram(
            'shared2d-pass',
            'shared2d/' +
              sampling +
              (paged ? '-paged' : '-sampled') +
              (srgb ? '-coded' : '-linear') +
              (repeat ? '-repeat' : ''),
            'whole',
            { sampling, paged, coded: srgb, repeat },
            gl.sharedWebGL2VertexSource,
            fragment(paged, srgb, repeat)
          );
  for (const srgb of [false, true])
    addProgram(
      'shared2d-pass',
      'shared2d/solid' + (srgb ? '-coded' : '-linear'),
      'whole',
      { kind: 'solid', coded: srgb },
      gl.sharedWebGL2SolidVertexSource,
      gl.sharedWebGL2SolidFragment(srgb)
    );
  for (const srgb of [false, true])
    for (const stable of [false, true])
      addProgram(
        'shared2d-resolve',
        'shared2d/resolve' + (srgb ? '-coded' : '-linear') + (stable ? '-stable' : ''),
        'whole',
        { coded: srgb, stablePresentation: stable },
        gl.sharedWebGL2ResolveVertexSource,
        gl.sharedWebGL2ResolveFragment(srgb, stable)
      );
  for (const mode of g.sharedEffects.EFFECT_PASSES)
    for (const srgb of [false, true])
      addProgram(
        'shared2d-effect',
        'shared2d/effect-' + mode + (srgb ? '-coded' : '-linear'),
        'whole',
        { mode, coded: srgb },
        gl.sharedWebGL2ResolveVertexSource,
        g.sharedEffects.sharedEffectGLSL(mode, srgb)
      );
  for (const effect of [false, true])
    addProgram(
      'shared2d-layer',
      'shared2d/layer' + (effect ? '-effect' : ''),
      'whole',
      { effect },
      gl.sharedWebGL2LayerVertexSource,
      effect ? gl.sharedWebGL2LayerEffectFragmentSource : gl.sharedWebGL2LayerFragmentSource
    );

  const summary = design => ({
    rows: design.rows.length,
    byHow: Object.fromEntries(
      ['single', 'pair', 'maximal'].map(how => [how, design.rows.filter(row => row.how === how).length])
    ),
    unreachableValues: design.unreachableValues,
    admittedPairs: design.admittedPairs,
    heldAdmittedPairs: design.heldAdmittedPairs
  });
  return {
    webgpu,
    webgl2,
    design: {
      wgsl: { factors: WGSL_FACTORS.length, clauses: WGSL_CLAUSES.length, ...summary(wgslDesign) },
      glsl: { factors: GLSL_FACTORS.length, clauses: GLSL_CLAUSES.length, ...summary(glslDesign) }
    },
    layouts
  };
}

/** The materials the engine makes with shader hooks, by public factories. */
export function hookProfiles(world3d) {
  const jelly = world3d.createStandardMaterial3D({});
  jelly.shader = world3d.createJellyShader3D();
  return [
    { id: 'water', material: world3d.createWaterMaterial3D() },
    { id: 'volumetric-fog', material: world3d.createVolumetricFog3D().materialAt(0) },
    ...['wood', 'stone', 'brick', 'plaster', 'metal', 'cloth', 'bark'].flatMap(surface => [
      { id: 'surface-' + surface, material: world3d.createSurfaceMaterial3D({ surface }) },
      { id: 'surface-' + surface + '-object', material: world3d.createSurfaceMaterial3D({ surface, space: 'object' }) }
    ]),
    { id: 'jelly', material: jelly },
    { id: 'rock', material: world3d.createRockMaterial3D({ waterLevel: 0 }), vertexColorsOnly: true }
  ];
}
