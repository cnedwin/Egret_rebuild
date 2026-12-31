// SPDX-License-Identifier: Apache-2.0
// The census rows of what is added to the World3D generators: the extensions of the engine's materials and of a
// scene, the textures of custom shaders, and the normals and movement a scene pass writes. A row is the flags of an
// ordinary draw and, beside them, what WebGPURenderer3D.features() adds to it.
import { TEST_MATERIAL_EXTENSION, TEST_SCENE_EXTENSION } from './test-extension.mjs';

const VERTEX = 1,
  FRAGMENT = 2;
const LIT = ['lambert', 'phong', 'standard', 'toon'];
/** Four textures of a custom shader as customTextures3D packs them: how many, and a bit for each that is an array. */
const FLAT = 4,
  MIXED = 4 | (8 << 1) | (8 << 3);

const wgslRead = (index, layered) =>
  'textureSampleLevel(customTexture' + index + ', customTextureSampler, uv, ' + (layered ? '1, ' : '') + '0.0)';
const glslRead = (index, layered) =>
  'textureLod(customTexture' + index + ', ' + (layered ? 'vec3(uv, 1.0)' : 'uv') + ', 0.0)';
const all = (read, packed) => [0, 1, 2, 3].map(index => read(index, (packed & (8 << index)) !== 0)).join(' + ');
/** Hooks that read four textures in each place a hook runs. */
export const textureHooks = packed => ({
  key: 'census-textures-' + packed,
  wgsl: `fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
    let read = ${all(wgslRead, packed)};
    if (read.a < 0.5) { discard; }
    return color * read;
}`,
  wgslVertex: `fn customVertex(worldPosition: vec3f, localPosition: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {
    return worldPosition + normal * (${all(wgslRead, packed)}).x;
}`,
  wgslNormal: `fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f {
    return normal + (${all(wgslRead, packed)}).xyz;
}`,
  glsl: `vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    vec4 read = ${all(glslRead, packed)};
    if (read.a < 0.5) discard;
    return color * read;
}`,
  glslVertex: `vec3 customVertex(vec3 worldPosition, vec3 localPosition, vec3 normal, vec2 uv, vec4 color) {
    return worldPosition + normal * (${all(glslRead, packed)}).x;
}`,
  glslNormal: `vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv) {
    return normal + (${all(glslRead, packed)}).xyz;
}`
});
export const TEXTURE_SETS = Object.freeze({ flat: FLAT, mixed: MIXED });

/**
 * The engine's materials that carry an extension, made by their public factories. One line for each kind, and one for
 * each choice of its options that changes the shader.
 */
export function extensionMaterials(world3d) {
  const map = world3d.createSolidTexture3D(255, 255, 255, 255),
    pixel = { width: 1, height: 1, data: new Uint8Array(4) };
  const kinds = [
    ['skin', world3d.createSkinMaterial3D, ['thicknessMap', 'faceShadowMap']],
    ['hair', world3d.createHairMaterial3D, ['directionMap', 'strandMap']],
    ['eye', world3d.createEyeMaterial3D, []],
    ['silk', world3d.createSilkMaterial3D, ['threadMap']]
  ];
  return [
    // Each kind without its own maps, with each of them alone and with all.
    ...kinds.flatMap(([kind, make, maps]) =>
      [[], ...maps.map(name => [name]), ...(maps.length > 1 ? [maps] : [])].map(present => ({
        id: ['character', kind, ...present].join('-'),
        material: make(Object.fromEntries(present.map(name => [name, map])))
      }))
    ),
    {
      id: 'terrain-layers',
      material: world3d.createTerrainLayersMaterial3D({
        colors: world3d.createTextureArray3D([pixel]),
        weights: { width: 1, height: 1, pages: [pixel.data] },
        layers: [{ size: 1 }]
      })
    }
  ];
}

/**
 * Each row: `id`; `flags`, what is known of the ordinary draw; `maximal`, whether every other flag it admits is set;
 * and `adds`: extensions, customTextures, outputs, manyMorphs, mipBias and, where the pass has attachments the draw
 * leaves alone, passOutputs.
 */
/** The material of an impostor, which carries the extension that draws its pictures. */
const impostorMaterial = world3d => {
  const data = { width: 4, height: 4, data: new Uint8Array(64) };
  return world3d.createImpostor3D({
    grid: 2,
    center: [0, 0, 0],
    radius: 1,
    roughness: 1,
    color: data,
    normalDepth: data
  }).material;
};
/** What the draws of a mass of instances never have: it places its instances by itself, and they are solid and still. */
const NOT_IN_MASS = [
  'instancing',
  'instanceColor',
  'skinning',
  'skinInstancing',
  'morph',
  'gpuParticles',
  'billboard',
  'screenSpace',
  'alphaBlend'
];

export function extensionRows({ wgsl3D, world3d }) {
  const rows = [],
    add = (id, flags, adds, maximal = false) => rows.push({ id, flags, adds, maximal });
  const own = TEST_MATERIAL_EXTENSION,
    scene = TEST_SCENE_EXTENSION,
    capabilities = wgsl3D.SCENE_SHADER_EXTENSIONS_3D;
  const each = (id, shading, extensions, flags = {}, adds = {}) => {
    const lit = LIT.includes(shading),
      shaped = { shading, normal: true, uv: true, ...flags };
    add(id + '-color', { ...shaped, pass: 'canvas' }, { extensions, ...adds });
    add(id + '-maximal', { ...shaped, pass: 'hdr-msaa' }, { extensions, ...adds }, true);
    // What the pass of a post-processed scene writes besides, with and without a value of the draw's own.
    add(id + '-outputs', { ...shaped, pass: 'hdr' }, { extensions, ...adds, outputs: lit ? 3 : 6 }, true);
    if (wgsl3D.composeExtensions3D(extensions, 0)?.some(wgsl3D.reachesDepth3D))
      for (const pass of ['depth', 'scene-depth']) add(id + '-' + pass, { ...shaped, pass }, { extensions, ...adds });
  };
  // Every slot at once, for every shading that has them.
  for (const shading of LIT) each('slots-' + shading, shading, [own, scene]);
  // An unlit material has no Surface for the slot after the lights to read.
  const flat = { ...own, key: 'census.flat', wgsl: { ...own.wgsl, lit: 'color += base.rgb * extensionParams[1].w;' } };
  each('slots-unlit', 'unlit', [flat]);
  each('slots-matcap', 'matcap', [flat]);
  each(
    'slots-textures',
    'standard',
    [{ ...own, key: 'census.bare', textures: [], uniforms: 0, wgsl: { lit: 'color *= 1.0;' } }],
    {},
    { customTextures: FLAT }
  );
  // A geometry with positions alone, whose coordinates, colors and tangents the vertex slots stand in for.
  add('slots-bare', { shading: 'standard', pass: 'canvas', normal: false, uv: false }, { extensions: [own] });
  // The engine's own: each capability of a scene alone, all of them together, and each material alone and with them.
  for (const extension of capabilities)
    for (const shading of LIT) each('scene-' + extension.key + '-' + shading, shading, [extension]);
  if (capabilities.length > 1) each('scene-all', 'standard', capabilities);
  for (const { id, material } of extensionMaterials(world3d)) {
    const flags = { alphaMask: material.alphaMode === 'mask', alphaBlend: material.alphaMode === 'blend' };
    each('material-' + id, material.shading, [material.extension.program], flags);
    if (capabilities.length > 0)
      each('material-' + id + '-scene', material.shading, [material.extension.program, ...capabilities], flags);
  }
  // Masses of instances: whole and fading, with a vertex hook and without, plain and cut out.
  const still = Object.fromEntries(NOT_IN_MASS.map(name => [name, false]));
  wgsl3D.MASS_SHADERS_3D.forEach((extension, index) => {
    const vertexHook = index >= 2;
    for (const shading of vertexHook ? ['standard', 'unlit'] : [...LIT, 'unlit', 'matcap'])
      for (const alphaMask of [false, true])
        each(
          extension.key + '-' + shading + (alphaMask ? '-mask' : ''),
          shading,
          [extension, ...(LIT.includes(shading) ? capabilities : [])],
          { ...still, vertexHook, alphaMask, map: alphaMask }
        );
    if (!vertexHook)
      each(
        extension.key + '-impostor',
        'standard',
        [extension, impostorMaterial(world3d).extension.program, ...capabilities],
        { ...still, vertexHook, alphaMask: false, doubleSided: true, normalMap: false, map: false }
      );
  });
  for (const [name, customTextures] of Object.entries(TEXTURE_SETS))
    for (const shading of ['standard', 'unlit']) {
      const flags = {
        shading,
        normal: true,
        uv: true,
        vertexHook: true,
        normalHook: shading === 'standard',
        fragmentHook: 'discard'
      };
      add('textures-' + name + '-' + shading, { ...flags, pass: 'canvas' }, { customTextures });
      add('textures-' + name + '-' + shading + '-maximal', { ...flags, pass: 'hdr-msaa' }, { customTextures }, true);
      add(
        'textures-' + name + '-' + shading + '-depth',
        { ...flags, normalHook: false, pass: 'depth' },
        { customTextures }
      );
    }
  // Every choice of attachments: 1 normals, 2 movement, and 4 and 8 where a draw wipes them.
  for (const shading of LIT)
    for (const outputs of [1, 2, 3, 9])
      add(
        'outputs-' + shading + '-' + outputs,
        { shading, pass: 'hdr' },
        { outputs, passOutputs: (outputs | (outputs >> 2)) & 3 },
        true
      );
  for (const shading of ['unlit', 'matcap'])
    for (const outputs of [2, 4, 6, 12])
      add('outputs-' + shading + '-' + outputs, { shading, pass: 'hdr' }, { outputs }, true);
  // A mesh that asked to blend more than eight morph targets at once.
  for (const pass of ['canvas', 'hdr-msaa', 'depth', 'scene-depth'])
    for (const maximal of [false, true])
      add(
        'morphs-' + pass + (maximal ? '-maximal' : ''),
        { shading: 'standard', pass, morph: true, morphNormals: maximal, skinning: maximal, skinInstancing: false },
        { manyMorphs: true },
        maximal
      );
  add(
    'morphs-added',
    { shading: 'standard', pass: 'hdr', morph: true, skinInstancing: false },
    { manyMorphs: true, extensions: [own, scene], outputs: 3 },
    true
  );
  // A surface seen through leaves both attachments as they are, and wipes the normals where it writes depth.
  for (const outputs of [0, 4])
    for (const seen of ['alphaBlend', 'transmission'])
      add(
        `outputs-seen-through-${seen}-${outputs}`,
        { shading: 'standard', pass: 'hdr', [seen]: true },
        { outputs, passOutputs: 3 }
      );
  // Every way the last frame may have placed a vertex, with and without a vertex hook, which is then run twice.
  const placed = {
    node: {},
    morph: { morph: true, morphNormals: true },
    skin: { skinning: true },
    'skin-morph': { skinning: true, morph: true },
    instances: { instancing: true },
    'instances-morph': { instancing: true, morph: true },
    crowd: { instancing: true, skinInstancing: true },
    'crowd-morph': { instancing: true, skinInstancing: true, morph: true },
    billboard: { billboard: true }
  };
  for (const [name, flags] of Object.entries(placed))
    for (const vertexHook of [false, true])
      add(
        'moved-' + name + (vertexHook ? '-hook' : ''),
        { shading: 'standard', pass: 'hdr', normal: true, uv: true, vertexHook, ...flags },
        { outputs: 2 }
      );
  // An extension that places the vertices itself runs the hook again, this frame's and the last one's.
  const again = {
    ...own,
    key: 'census.again',
    uniforms: 0,
    textures: [],
    moves: true,
    wgsl: {
      vertexWorld: `world = vec4f(customVertex(world.xyz, position, normal, vertexUv, vertexColor), 1.0);
    if (writesVelocity) { previousWorld = vec4f(lastCustomVertex(previousWorld.xyz, position, normal, vertexUv, vertexColor), 1.0); }`
    }
  };
  for (const [pass, outputs] of [
    ['hdr', 2],
    ['canvas', 0],
    ['depth', 0]
  ])
    add(
      'moved-again-' + pass,
      { shading: 'standard', pass, normal: true, uv: true, vertexHook: true },
      { extensions: [again], ...(outputs ? { outputs } : {}) }
    );
  // The maps of a scene that is gathered from several frames are read a little sharper, seen through or not.
  for (const shading of [...LIT, 'unlit', 'matcap'])
    add('gathered-' + shading, { shading, pass: 'hdr' }, { outputs: 2, mipBias: true }, true);
  // A picture behind the scene that stays on the screen.
  add(
    'gathered-screen',
    { shading: 'unlit', pass: 'hdr', screenSpace: true, map: true, uv: true },
    { outputs: 2, mipBias: true }
  );
  add('gathered-layers', { shading: 'standard', pass: 'hdr', splat: true }, { outputs: 2, mipBias: true }, true);
  add(
    'gathered-seen-through',
    { shading: 'standard', pass: 'hdr', alphaBlend: true, map: true, uv: true },
    { outputs: 0, passOutputs: 2, mipBias: true }
  );
  add(
    'morphs-moved',
    { shading: 'standard', pass: 'hdr', morph: true, skinning: true, skinInstancing: false },
    { manyMorphs: true, outputs: 2, mipBias: true },
    true
  );
  return rows;
}

/** The features of an ordinary draw with what a row adds, completed as WebGPURenderer3D.features() completes them. */
export function withAdditions(wgsl3D, features, adds, geometry) {
  const { extensions = [], customTextures = 0, outputs = 0, manyMorphs = false, mipBias = false } = adds;
  const parts = features.depthOnly ? extensions.filter(wgsl3D.reachesDepth3D) : [...extensions];
  if ((outputs & 2) !== 0)
    parts.push(features.screenSpace ? wgsl3D.SCREEN_VELOCITY_EXTENSION_3D : wgsl3D.VELOCITY_EXTENSION_3D);
  const composed = wgsl3D.composeExtensions3D(parts, customTextures),
    asks = need => composed?.some(extension => extension.needs.includes(need)) === true;
  return {
    ...features,
    ...(composed ? { extensions: composed } : {}),
    ...(customTextures > 0 ? { customTextures } : {}),
    ...(outputs !== 0 ? { outputs } : {}),
    ...(manyMorphs ? { manyMorphs } : {}),
    ...(mipBias ? { mipBias } : {}),
    ...(geometry && asks('normal') ? { normal: true } : {}),
    ...(geometry && asks('uv') ? { uv: true } : {}),
    ...(geometry && asks('tangent') ? { tangent: true } : {})
  };
}

const OUTPUT_FORMATS = ['rgb10a2unorm', 'rg16float'];
/** Attachments 1 and 2 of a pass, as WebGPURenderer3D.outputTargets() makes them for a draw. */
export function outputTargets(features, passOutputs) {
  const outputs = features.outputs ?? 0,
    written = outputs | (outputs >> 2),
    pass = passOutputs ?? written & 3;
  return OUTPUT_FORMATS.filter((_, index) => pass >> index !== 0).map((format, index) =>
    (pass & (1 << index)) === 0 ? null : (written & (1 << index)) !== 0 ? { format } : { format, writeMask: 0 }
  );
}

/** The bind group layouts of a draw as ExtensionBindings3D makes them, with a name; `shared` are the ordinary ones. */
export function extendedLayout(features, shared) {
  const { depthOnly, extensions, customTextures = 0, manyMorphs = false } = features,
    names = depthOnly ? 'world3d-depth' : 'world3d-color';
  if (!extensions && customTextures === 0 && !manyMorphs) return { name: names };
  const [frame, material, object, draw] = shared[names];
  const storage = { type: 'read-only-storage' },
    both = VERTEX | FRAGMENT;
  const own = extensions?.find(extension => extension.uniforms > 0 || extension.textures.length > 0),
    kinds = own?.textures.map(texture => texture.kind) ?? [],
    buffers = extensions?.flatMap(extension => extension.drawData) ?? [],
    pictures = customTextures & 7;
  const layered = index => (customTextures & (8 << index)) !== 0;
  return {
    name:
      names +
      (extensions ? '+' : '') +
      (own?.uniforms ? ' params' : '') +
      kinds.map(kind => ' ' + kind).join('') +
      (customTextures ? ' own:' + customTextures : '') +
      (buffers.length ? ' draw:' + buffers.length : '') +
      (manyMorphs ? ' wide' : ''),
    groups: [
      [
        ...frame,
        ...(extensions ? [{ binding: 9, visibility: both, buffer: {} }] : []),
        ...(extensions && !depthOnly
          ? [
              { binding: 10, visibility: FRAGMENT, buffer: storage },
              { binding: 11, visibility: FRAGMENT, texture: { viewDimension: 'cube-array' } },
              { binding: 12, visibility: VERTEX, buffer: storage }
            ]
          : [])
      ],
      [
        ...material,
        ...(own?.uniforms ? [{ binding: 15, visibility: both, buffer: {} }] : []),
        ...kinds.map((viewDimension, index) => ({ binding: 16 + index, visibility: both, texture: { viewDimension } })),
        ...Array.from({ length: pictures }, (_, index) => ({
          binding: 19 - index,
          visibility: both,
          texture: layered(index) ? { viewDimension: '2d-array' } : {}
        })),
        ...(kinds.length ? [{ binding: 20, visibility: both, sampler: {} }] : []),
        ...(pictures ? [{ binding: 21, visibility: both, sampler: {} }] : [])
      ],
      // Many morph targets take two of the slots a draw has in the buffer of the objects.
      manyMorphs ? object.map(entry => ({ ...entry, buffer: { ...entry.buffer, minBindingSize: 512 } })) : object,
      [...draw, ...buffers.map((_, index) => ({ binding: 2 + index, visibility: VERTEX, buffer: storage }))]
    ]
  };
}

/** The programs of masses of instances on WebGL2: the material, the flags of its draws, and what is made of them. */
export function massPrograms(world3d) {
  const color = ['normal', 'uv', 'toneMapped'],
    maximal = [...color, 'tangent', 'color', 'receiveShadow', 'environment', 'fog'],
    depth = ['depthOnly', 'normal', 'uv'],
    impostor = impostorMaterial(world3d);
  const materials = ['standard', 'lambert', 'phong', 'toon', 'unlit', 'matcap'].flatMap(shading =>
    ['opaque', 'mask'].map(alphaMode => ({
      id: shading + '-' + alphaMode,
      material: new world3d.Material3D(shading, { alphaMode })
    }))
  );
  return [...materials, { id: 'impostor', material: impostor, impostor: true }].flatMap(
    ({ id, material, impostor = false }) =>
      Object.entries({ color, maximal, depth }).flatMap(([kind, flags]) =>
        [false, true].map(fading => ({
          id: id + (fading ? '-fading' : '') + '-' + kind,
          material,
          kind,
          flags,
          fading,
          impostor
        }))
      )
  );
}

/** Materials whose custom shader reads textures, for the WebGL2 programs. */
export function textureMaterials(world3d) {
  const flat = world3d.createSolidTexture3D(255, 255, 255, 255),
    array = world3d.createTextureArray3D([0, 1].map(() => ({ width: 1, height: 1, data: new Uint8Array(4) })));
  return Object.entries(TEXTURE_SETS).flatMap(([name, packed]) =>
    ['standard', 'unlit'].map(shading => {
      const material = new world3d.Material3D(shading);
      material.shader = world3d.createCustomShader3D({
        ...textureHooks(packed),
        textures: [0, 1, 2, 3].map(index => ((packed & (8 << index)) !== 0 ? array : flat))
      });
      return { id: 'textures-' + name + '-' + shading, material, packed };
    })
  );
}
