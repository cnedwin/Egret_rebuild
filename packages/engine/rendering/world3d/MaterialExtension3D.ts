// SPDX-License-Identifier: Apache-2.0
// What the engine's own materials and scene capabilities add to the WebGPU shaders without a copy of them: pieces of
// WGSL put into named slots of the one generator, numbers and textures. Internal: no public entry exports it, and
// WebGL2 draws such a material as if it had no extension.
import { World3DError } from './core3D.js';
import type { CubeTexture3D, Texture3D } from './Texture3D.js';
import type { TextureArray3D } from './TextureArray3D.js';

/**
 * The places in the generator that take a piece of WGSL. A piece may read and assign the names given with its slot.
 * Pieces of statements are blocks of their own, so what one declares ends with it: to carry a value to a later slot,
 * write a `var<private>` in `declare`. A color module has every slot its shading has; a module of a shadow map or a
 * depth image has only those marked (depth), and none of them unless the extension moves vertices or cuts pixels.
 *
 * Module scope:
 * - `declare` (depth): functions, constants and private variables. Everywhere: `object`, `material`, `frameExt`,
 *   `PI`, `surfacePixel`, `extensionParams`, `extensionSampler`, the extension's textures, `geometryHasUv`,
 *   `geometryHasTangent`. Of `frame` only `viewProjection` and `view`, which in a shadow map are the light's.
 * - `declareColor`: the same for color modules alone, which also know the whole `frame`, `Surface`, `shadowMap`,
 *   `environmentMap` with `environmentSampler`, `probeData`, `reflectionProbes`, `tiledLights`, `sceneColor`,
 *   `sceneDepthMap`, `shadowFactor`, `toneMap` and the rest of the lighting functions, and `mipBias()`: the levels to
 *   add in `textureSampleBias` so that a picture gathered from several frames stays sharp, 0 without one. Derivatives
 *   for `textureSampleGrad` are multiplied by `exp2(mipBias())`.
 * - `varyings` (depth): members of VertexOutput, `@location(8)` to `@location(15)`, each ending in a comma. A module
 *   carries at most 15 varyings with the engine's six, so take no more than needed. 8 and 9 are the velocity's, 10 a
 *   fade or random number of the instance, 11 and 12 characters, 13 and 14 ground, 15 is free.
 *
 * Vertex stage:
 * - `vertexLocal` (depth): `position` and `normal` of the geometry, morphed, before pose, instance and place;
 *   `input`; `vertexUv`, `vertexColor` and `vertexTangent`, which are (0, 0), white and (1, 0, 0, 1) where the
 *   geometry has none.
 * - `vertexWorld` (depth): the same, and `world`, `model` and `normalMatrix`. `normal` is still the geometry's.
 *   Where `writesVelocity`, `previousWorld` is the vertex as the last frame placed it, by its last matrix, bones,
 *   instance, morph targets and vertex hook: a piece that moves `world` by the time moves it too, by the last frame's
 *   time. A piece that places the vertex itself, and so calls the material's `customVertex` again where there is one,
 *   calls `lastCustomVertex`, of the same arguments, for `previousWorld`: that is the hook with its last numbers.
 * - `vertexOutput` (depth): `output`, complete, and all of the above. Fill the varyings here.
 *
 * Fragment stage, in this order:
 * - `base`: `base`, the color and alpha of the maps; `input`; `duvx`, `duvy`, `dpx`, `dpy`, the derivatives of
 *   `input.uv` and `input.worldPosition`. The last slot where `textureSample` may be called: later ones follow
 *   branches and need `textureSampleGrad` or `textureSampleLevel`.
 * - `depth` (depth): `base` and `input`. Its `discard` cuts the same pixels from the color pass, the shadow maps and
 *   the depth image, so it may use only what all three have: `base` there is the color times the map, without the
 *   `base` slot. A place on screen is `input.clip.xy`; in a shadow map that is the map's own.
 * - `normal` (lit shadings): `n`, the world normal after the normal map, to be left normalized; `nearSide`; `base`.
 * - `surface` (lit): `s`, the Surface with albedo, normal, view, f0, roughness and metallic; `occlusion`; `n`.
 *   A change of `s.albedo` or `s.metallic` does not reach `s.f0` by itself.
 * - `shade` (lit): the body of `fn shade(s: Surface, l: vec3f, radiance: vec3f) -> vec3f`, called for every light.
 *   One extension of a draw may have it. `radiance` is the light before its shadow: multiply by `lightVisible`
 *   yourself. `shadeDefault(s, l, radiance)` is what the material would have done, also without the shadow.
 * - `irradiance` (lit): `irradiance`, the light from everywhere without the albedo; `s`, `diffuseAlbedo`.
 * - `prefiltered` (standard, without a mirror image): `reflectedLight`, what the surroundings send along `reflected`;
 *   `nv`, `s`, `occlusion`.
 * - `lit`: `color`, linear light with emission, before hook, fog and tone mapping; `base`; `s` where lit.
 * - `output`: `color`, as it is stored, and `base`.
 */
export const SHADER_SLOTS_3D = [
  'declare',
  'declareColor',
  'varyings',
  'vertexLocal',
  'vertexWorld',
  'vertexOutput',
  'base',
  'depth',
  'normal',
  'surface',
  'shade',
  'irradiance',
  'prefiltered',
  'lit',
  'output'
] as const;
export type ShaderSlot3D = (typeof SHADER_SLOTS_3D)[number];
/** What a slot's texture is in WGSL, and what the material must give for it. */
export type ExtensionTextureKind3D = '2d' | '2d-array' | 'cube';
export type ExtensionTexture3D = Texture3D | TextureArray3D | CubeTexture3D;
/**
 * What a draw's geometry should supply where it has it. `normal`, `uv` and `tangent` are otherwise bound only for
 * passes and maps that read them; `instance` gives `input.instanceIndex`.
 */
export type ExtensionNeed3D = 'normal' | 'uv' | 'tangent' | 'instance';

export const SHADER_EXTENSION_LIMITS_3D = Object.freeze({ maxTextures: 4, maxUniforms: 128, maxDrawData: 5 } as const);

/** An addition to the shaders. Made once by `defineShaderExtension3D` and shared by all materials that use it. */
export interface ShaderExtension3D {
  /** Names the text. It is part of the pipelines' keys, so another text needs another key. */
  readonly key: string;
  /** Its name in `renderer.info.features`, where several texts are one thing to a game; `key` unless given. */
  readonly feature?: string;
  /** Smaller comes first where two extensions fill one slot; equal ones go by key. */
  readonly order: number;
  readonly wgsl: Readonly<Partial<Record<ShaderSlot3D, string>>>;
  /** Textures under names of the extension's own, sampled with `extensionSampler`: linear, mipmapped, repeating. */
  readonly textures: readonly { readonly name: string; readonly kind: ExtensionTextureKind3D }[];
  /** How many floats `extensionParams` holds, four to a vec4f. */
  readonly uniforms: number;
  readonly needs: readonly ExtensionNeed3D[];
  /**
   * Read-only storage of one draw, for the vertex stage: `name` in WGSL and its `type`, as `array<mat4x4f>`. The
   * renderer finds the buffers by name.
   */
  readonly drawData: readonly { readonly name: string; readonly type: string }[];
  /**
   * Its `vertexWorld` gives `previousWorld` where the renderer does not know the last place: for billboards, and for
   * draws it places itself. Without one that does, the velocity of those is left out.
   */
  readonly moves: boolean;
}
/** What a material carries for an extension. */
export interface MaterialExtension3D {
  readonly program: ShaderExtension3D;
  /** `program.uniforms` floats, read each time the material is drawn. */
  readonly uniforms: Float32Array;
  /** By name. One that is missing or disposed of reads white. */
  readonly textures: Record<string, ExtensionTexture3D | undefined>;
}

const invalid = (what: string): World3DError => new World3DError('WORLD3D_INPUT_INVALID', what);
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
// Compiled pipelines are found by key, so a key that came with two texts would draw one with the other's.
const texts = new Map<string, string>();

/** Check, complete and freeze an extension. The same input may be given again. */
export function defineShaderExtension3D(
  input: Pick<ShaderExtension3D, 'key' | 'wgsl'> & Partial<ShaderExtension3D>
): ShaderExtension3D {
  const { key, wgsl } = input;
  if (typeof key !== 'string' || !/^[A-Za-z0-9_.:-]+$/.test(key))
    throw invalid('shader extension key must be letters, digits and "_.:-", not ' + String(key));
  const named = 'shader extension "' + key + '" ';
  for (const [slot, text] of Object.entries(wgsl)) {
    if (!SHADER_SLOTS_3D.includes(slot as ShaderSlot3D))
      throw invalid(named + 'has no slot ' + slot + '; slots are ' + SHADER_SLOTS_3D.join(', '));
    if (typeof text !== 'string' || text.trim() === '') throw invalid(named + 'leaves slot ' + slot + ' without text');
    if (/@(?:vertex|fragment|compute)\b/.test(text)) throw invalid(named + 'must not declare an entry point');
  }
  const uniforms = input.uniforms ?? 0,
    textures = input.textures ?? [],
    needs = input.needs ?? [],
    drawData = input.drawData ?? [];
  if (!Number.isInteger(uniforms) || uniforms < 0 || uniforms % 4 !== 0)
    throw invalid(named + 'uniforms must be a multiple of 4 floats, not ' + uniforms);
  if (uniforms > SHADER_EXTENSION_LIMITS_3D.maxUniforms)
    throw new World3DError('WORLD3D_BUDGET', named + 'takes at most 128 uniform floats');
  if (textures.length > SHADER_EXTENSION_LIMITS_3D.maxTextures)
    throw new World3DError('WORLD3D_BUDGET', named + 'takes at most 4 textures');
  if (drawData.length > SHADER_EXTENSION_LIMITS_3D.maxDrawData)
    throw new World3DError('WORLD3D_BUDGET', named + 'takes at most 5 storage buffers a draw');
  const names = new Set<string>();
  for (const { name } of [...textures, ...drawData]) {
    if (!NAME.test(name) || names.has(name)) throw invalid(named + 'has no use for the name ' + name);
    names.add(name);
  }
  for (const [, place] of (wgsl.varyings ?? '').matchAll(/@location\(\s*(\d+)\s*\)/g))
    if (Number(place) < 8 || Number(place) > 15)
      throw invalid(named + 'varyings take @location(8) to @location(15), not ' + place);
  const extension: ShaderExtension3D = Object.freeze({
    key,
    ...(input.feature === undefined ? {} : { feature: input.feature }),
    order: input.order ?? 0,
    wgsl: Object.freeze({ ...wgsl }),
    textures: Object.freeze(textures.map(texture => Object.freeze({ ...texture }))),
    uniforms,
    needs: Object.freeze([...needs]),
    drawData: Object.freeze(drawData.map(data => Object.freeze({ ...data }))),
    moves: input.moves ?? false
  });
  const text = JSON.stringify(extension),
    known = texts.get(key);
  if (known !== undefined && known !== text)
    throw invalid(named + 'was defined before with another text; give each text its own key');
  texts.set(key, text);
  return extension;
}

/** What `material.extension` takes, with its numbers at 0 unless given. */
export function createMaterialExtension3D(
  program: ShaderExtension3D,
  input: {
    readonly uniforms?: ArrayLike<number>;
    readonly textures?: Readonly<Record<string, ExtensionTexture3D | undefined>>;
  } = {}
): MaterialExtension3D {
  const uniforms = new Float32Array(program.uniforms);
  if (input.uniforms) {
    if (input.uniforms.length > uniforms.length)
      throw new World3DError(
        'WORLD3D_BUDGET',
        'shader extension "' + program.key + '" holds ' + uniforms.length + ' floats, not ' + input.uniforms.length
      );
    uniforms.set(input.uniforms);
  }
  for (const name of Object.keys(input.textures ?? {}))
    if (!program.textures.some(texture => texture.name === name))
      throw invalid('shader extension "' + program.key + '" has no texture named ' + name);
  return { program, uniforms, textures: { ...input.textures } };
}
