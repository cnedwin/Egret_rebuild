// SPDX-License-Identifier: Apache-2.0
// Puts the pieces of WGSL that materials and scene capabilities add into the slots of the material generator, and
// declares what they bind. MaterialExtension3D.ts says what each slot offers. A draw without extensions gets empty
// strings here, so its shader is the text it has always been.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { customTextureCount3D, isCustomArray3D } from '../../rendering/world3d/Material3D.js';
import { SHADER_EXTENSION_LIMITS_3D } from '../../rendering/world3d/MaterialExtension3D.js';
import type {
  ExtensionNeed3D,
  ExtensionTextureKind3D,
  ShaderExtension3D,
  ShaderSlot3D
} from '../../rendering/world3d/MaterialExtension3D.js';
import { FRAME_EXT_COLOR_WGSL_3D, FRAME_EXT_WGSL_3D } from './frameExt3D.js';
import { SCENE_OUTPUTS_3D } from './sceneOutputs3D.js';
import type { ShaderFeatures3D } from './wgsl3D.js';

export {
  SHADER_SLOTS_3D,
  createMaterialExtension3D,
  defineShaderExtension3D
} from '../../rendering/world3d/MaterialExtension3D.js';
export type {
  ExtensionTexture3D,
  ExtensionTextureKind3D,
  MaterialExtension3D,
  ShaderExtension3D,
  ShaderSlot3D
} from '../../rendering/world3d/MaterialExtension3D.js';

/** Bindings of the material group past the default ones. */
export const EXTENSION_BINDINGS_3D = Object.freeze({
  params: 15,
  /** The first of an extension's textures; the next ones follow it up to 19. */
  textures: 16,
  /** The first of a custom shader's own, which follow it down: a pass that leaves out either finds the other in place. */
  customTexture0: 19,
  sampler: 20,
  customSampler: 21
} as const);
const TEXTURE_TYPES: Readonly<Record<ExtensionTextureKind3D, string>> = {
  '2d': 'texture_2d<f32>',
  '2d-array': 'texture_2d_array<f32>',
  'cube': 'texture_cube<f32>'
};

/** Put the extensions of a draw in order and refuse what cannot stand together. Undefined when there are none. */
export function composeExtensions3D(
  extensions: readonly ShaderExtension3D[],
  customTextures: number
): readonly ShaderExtension3D[] | undefined {
  if (extensions.length === 0) return undefined;
  const sorted = [...extensions].sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const places = new Map<string, string>(),
    names = new Set<string>();
  let shade: string | undefined,
    textures = customTextureCount3D(customTextures),
    data = 0;
  sorted.forEach((extension, index) => {
    const { key, wgsl } = extension;
    if (sorted[index + 1]?.key === key)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'shader extension "' + key + '" is given twice for one draw');
    if (wgsl.shade !== undefined) {
      if (shade !== undefined)
        throw new World3DError(
          'WORLD3D_INPUT_INVALID',
          'shader extensions "' + shade + '" and "' + key + '" both fill the slot shade, which one draw has once'
        );
      shade = key;
    }
    for (const [, place] of (wgsl.varyings ?? '').matchAll(/@location\(\s*(\d+)\s*\)/g)) {
      const taken = places.get(place!);
      if (taken !== undefined)
        throw new World3DError(
          'WORLD3D_INPUT_INVALID',
          'shader extensions "' + taken + '" and "' + key + '" both take the varying @location(' + place + ')'
        );
      places.set(place!, key);
    }
    for (const { name } of [...extension.textures, ...extension.drawData]) {
      if (names.has(name))
        throw new World3DError('WORLD3D_INPUT_INVALID', 'two shader extensions of one draw bind the name ' + name);
      names.add(name);
    }
    textures += extension.textures.length;
    data += extension.drawData.length;
  });
  if (textures > SHADER_EXTENSION_LIMITS_3D.maxTextures)
    throw new World3DError(
      'WORLD3D_BUDGET',
      'a material takes at most 4 textures for its extension and its custom shader together, not ' + textures
    );
  if (data > SHADER_EXTENSION_LIMITS_3D.maxDrawData)
    throw new World3DError('WORLD3D_BUDGET', 'the shader extensions of one draw read more than 5 storage buffers');
  return Object.freeze(sorted);
}
/** Whether a pass that keeps only depth has to run the extension: it moves vertices or cuts pixels. */
export function reachesDepth3D({ wgsl }: ShaderExtension3D): boolean {
  return wgsl.vertexLocal !== undefined || wgsl.vertexWorld !== undefined || wgsl.depth !== undefined;
}
/** Whether an extension of the draw fills the slot. */
export function hasSlot3D(f: ShaderFeatures3D, slot: ShaderSlot3D): boolean {
  return f.extensions?.some(extension => extension.wgsl[slot] !== undefined) === true;
}
/** Whether an extension of the draw asks for this of the geometry. */
export function needs3D(f: ShaderFeatures3D, need: ExtensionNeed3D): boolean {
  return f.extensions?.some(extension => extension.needs.includes(need)) === true;
}

/** Slots whose text stands at module scope or in a struct. The others hold statements, each piece in a block. */
const BARE: ReadonlySet<ShaderSlot3D> = new Set<ShaderSlot3D>(['declare', 'declareColor', 'varyings', 'shade']);
/** The text of a slot, to be put right before the statement that follows it: empty without an extension that fills it. */
export function slot3D(f: ShaderFeatures3D, slot: ShaderSlot3D): string {
  if (f.extensions === undefined) return '';
  let text = '';
  for (const { key, wgsl } of f.extensions) {
    const piece = wgsl[slot]?.trim();
    if (piece === undefined) continue;
    text +=
      slot === 'varyings'
        ? '\n    ' + piece
        : BARE.has(slot)
          ? '\n' + piece + '\n'
          : '{ // ' + key + '\n        ' + piece + '\n    }\n    ';
  }
  return text;
}

/**
 * The declarations that follow the shared ones: what the extended groups bind, the constants an extension may ask,
 * and the extensions' own module-scope text. A depth pass binds less, so it is told less.
 */
export function extensionDeclarations3D(f: ShaderFeatures3D): string {
  const { extensions = [], customTextures = 0 } = f;
  let text = '',
    binding = EXTENSION_BINDINGS_3D.textures,
    data = 2;
  if (extensions.length > 0) {
    text += FRAME_EXT_WGSL_3D;
    if (!f.depthOnly) text += FRAME_EXT_COLOR_WGSL_3D;
    if (!f.depthOnly) text += 'fn mipBias() -> f32 { return frame.fogParams.w; }\n';
    text += `const geometryHasUv: bool = ${f.uv};\nconst geometryHasTangent: bool = ${f.tangent};\n`;
    text += `const writesVelocity: bool = ${((f.outputs ?? 0) & SCENE_OUTPUTS_3D.velocity) !== 0};\nvar<private> previousWorld: vec4f;\n`;
    for (const extension of extensions) {
      if (extension.uniforms > 0)
        text += `@group(1) @binding(${EXTENSION_BINDINGS_3D.params}) var<uniform> extensionParams: array<vec4f, ${extension.uniforms / 4}>;\n`;
      for (const { name, kind } of extension.textures)
        text += `@group(1) @binding(${binding++}) var ${name}: ${TEXTURE_TYPES[kind]};\n`;
      if (extension.textures.length > 0)
        text += `@group(1) @binding(${EXTENSION_BINDINGS_3D.sampler}) var extensionSampler: sampler;\n`;
      for (const { name, type } of extension.drawData)
        text += `@group(3) @binding(${data++}) var<storage, read> ${name}: ${type};\n`;
    }
  }
  if (customTextures > 0) {
    text += '\n';
    for (let index = 0; index < customTextureCount3D(customTextures); index++)
      text += `@group(1) @binding(${EXTENSION_BINDINGS_3D.customTexture0 - index}) var customTexture${index}: ${TEXTURE_TYPES[isCustomArray3D(customTextures, index) ? '2d-array' : '2d']};\n`;
    text += `@group(1) @binding(${EXTENSION_BINDINGS_3D.customSampler}) var customTextureSampler: sampler;\n`;
  }
  text += slot3D(f, 'declare');
  if (!f.depthOnly) text += slot3D(f, 'declareColor');
  return text;
}
/** What a draw's extensions add to the key of its shader. */
export function extensionKey3D(f: ShaderFeatures3D): string {
  let key = '';
  for (const extension of f.extensions ?? []) key += ' +' + extension.key;
  if (f.customTextures) key += ' textures:' + f.customTextures;
  if (f.outputs) key += ' outputs:' + f.outputs;
  return key;
}
