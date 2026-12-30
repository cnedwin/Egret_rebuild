// SPDX-License-Identifier: Apache-2.0
// Surface descriptions consumed by the first-party shader library. All color
// values are linear RGB; factories accept 0xRRGGBB sRGB hex for convenience.
import { Resource3D, World3DError } from './core3D.js';
import type { MaterialExtension3D } from './MaterialExtension3D.js';
import { colorFromHex } from './math3D.js';
import { Texture3D } from './Texture3D.js';
import { TextureArray3D } from './TextureArray3D.js';

/**
 * A fragment hook that post-processes a material's shaded color. Supply the
 * function in each shading language you target:
 *   GLSL:  vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv)  reading uCustom[0..3]
 *   WGSL:  fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f  reading material.custom[0..3]
 * `color` is linear and not yet fogged or tone mapped; return the new color and alpha.
 * A backend without source for its language draws the material unchanged.
 *
 * A vertex hook displaces vertices in world space, in the visible pass and in
 * shadow maps alike, so swaying foliage casts swaying shadows:
 *   GLSL:  vec3 customVertex(vec3 worldPosition, vec3 localPosition, vec3 normal, vec2 uv, vec4 color)
 *   WGSL:  fn customVertex(worldPosition: vec3f, localPosition: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f
 * Return the new world position. Use only the arguments and the custom
 * parameters; per-frame camera data is not available while drawing shadows.
 * `color` is the vertex color when the material enables vertexColors, else white.
 *
 * A normal hook replaces the shading normal of a lit material before any
 * light is computed, for surfaces whose detail is a formula rather than a
 * texture, such as ripples on water:
 *   GLSL:  vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv)
 *   WGSL:  fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f
 * The result is normalized for you.
 *
 * All of these are places in the world, so a pattern laid by them stays put while a model moves through it. With
 * `objectSpace: true` the fragment and normal hooks can read the surface in the geometry's own coordinates too, before
 * its pose, its instance and its place in the scene, under the same names in both languages:
 *   `objectPosition`, `objectNormal` (vec3): where on the model this is, and its normal there; a geometry without
 *   normals gives the facet's, towards the camera
 *   `objectSlopeToWorld(slope, normal)`: the slope of a height over `objectPosition` as a vector along the surface in
 *   the world, to take from the normal for relief that turns with the model
 *
 * With `textures`, up to four pictures of your own can be read in every hook, under names that do not change:
 *   GLSL:  texture(customTexture0, uv) to customTexture3
 *   WGSL:  textureSample(customTexture0, customTextureSampler, uv) to customTexture3; in a vertex hook, or after a
 *          branch, textureSampleLevel or textureSampleGrad
 * A TextureArray3D among them has the layer as well: texture(customTexture0, vec3(uv, 2.0)) in GLSL, and
 * textureSample(customTexture0, customTextureSampler, uv, 2) in WGSL.
 * WGSL has one sampler for all of them, with the wrapping, filters and anisotropy of the first, so give them the same.
 * Coordinates are used as they are: `offset`, `repeat` and `rotation` belong to `material.map`. The picture of a
 * RenderTarget3D has its first row at the top on WebGPU and at the bottom on WebGL2.
 */
export interface CustomShader3D {
  /** Identifies the source; materials with the same key share compiled programs. */
  readonly key: string;
  readonly glsl?: string;
  /** Optional native Metal source; GLSL/WGSL are not implicitly translated. */
  readonly msl?: string;
  readonly wgsl?: string;
  readonly glslVertex?: string;
  readonly mslVertex?: string;
  readonly wgslVertex?: string;
  readonly glslNormal?: string;
  readonly mslNormal?: string;
  readonly wgslNormal?: string;
  /** When true, customNormal in GLSL and WGSL returns a vec4. Its w multiplies roughness before clamping. */
  readonly normalRoughness?: boolean;
  /** The fragment and normal hooks read the geometry's own coordinates, as described above. */
  readonly objectSpace?: boolean;
  /** Four vec4 parameters, written by the application (time, colors, thresholds). */
  readonly uniforms: Float32Array;
  /**
   * The pictures the hooks read, as described above. An entry may be replaced by another of its kind at any time; how
   * many there are stays.
   */
  readonly textures?: (Texture3D | TextureArray3D)[];
}
/** The most textures a custom shader takes, on both renderers. */
const MAX_CUSTOM_TEXTURES = 4;
/**
 * The textures of a custom shader in one number that programs are told apart by: how many there are in the lowest three
 * bits, and above them a bit for each that is an array.
 * @internal
 */
export function customTextures3D(shader: CustomShader3D | undefined): number {
  const textures = shader?.textures;
  if (textures === undefined) return 0;
  let packed = textures.length;
  for (let index = 0; index < textures.length; index++)
    if (textures[index] instanceof TextureArray3D) packed |= 8 << index;
  return packed;
}
/** @internal */
export const customTextureCount3D = (packed: number): number => packed & 7;
/** @internal */
export const isCustomArray3D = (packed: number, index: number): boolean => (packed & (8 << index)) !== 0;
/** Makes a material drawn by shaders of your own. */
export function createCustomShader3D(input: {
  readonly key: string;
  readonly glsl?: string;
  /** Optional native Metal source; GLSL/WGSL are not implicitly translated. */
  readonly msl?: string;
  readonly wgsl?: string;
  readonly glslVertex?: string;
  readonly mslVertex?: string;
  readonly wgslVertex?: string;
  readonly glslNormal?: string;
  readonly mslNormal?: string;
  readonly wgslNormal?: string;
  /** When true, customNormal in GLSL and WGSL returns a vec4. Its w multiplies roughness before clamping. */
  readonly normalRoughness?: boolean;
  readonly objectSpace?: boolean;
  readonly uniforms?: ArrayLike<number>;
  readonly textures?: readonly (Texture3D | TextureArray3D)[];
}): CustomShader3D {
  if (!input || typeof input.key !== 'string' || input.key.length === 0 || /[\s|/]/.test(input.key))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'shader key');
  if (
    input.msl === undefined &&
    input.mslVertex === undefined &&
    input.mslNormal === undefined &&
    input.glsl === undefined &&
    input.wgsl === undefined &&
    input.glslVertex === undefined &&
    input.wgslVertex === undefined &&
    input.glslNormal === undefined &&
    input.wgslNormal === undefined
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'shader source');
  if (
    input.normalRoughness !== undefined &&
    (typeof input.normalRoughness !== 'boolean' ||
      (input.normalRoughness && input.glslNormal === undefined && input.wgslNormal === undefined))
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'shader normalRoughness');
  if (input.objectSpace !== undefined && typeof input.objectSpace !== 'boolean')
    throw new World3DError('WORLD3D_INPUT_INVALID', 'shader objectSpace');
  const textures = input.textures === undefined ? [] : input.textures;
  if (
    !Array.isArray(textures) ||
    textures.some(texture => !(texture instanceof Texture3D || texture instanceof TextureArray3D))
  )
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'textures of shader "' + input.key + '" must be Texture3D or TextureArray3D'
    );
  if (textures.length > MAX_CUSTOM_TEXTURES)
    throw new World3DError(
      'WORLD3D_BUDGET',
      'shader "' + input.key + '" takes at most 4 textures, not ' + textures.length
    );
  const uniforms = new Float32Array(16);
  if (input.uniforms) uniforms.set(Array.from(input.uniforms).slice(0, 16));
  return Object.freeze({
    key: input.key,
    ...(input.glsl === undefined ? {} : { glsl: input.glsl }),
    ...(input.msl === undefined ? {} : { msl: input.msl }),
    ...(input.mslVertex === undefined ? {} : { mslVertex: input.mslVertex }),
    ...(input.mslNormal === undefined ? {} : { mslNormal: input.mslNormal }),
    ...(input.wgsl === undefined ? {} : { wgsl: input.wgsl }),
    ...(input.glslVertex === undefined ? {} : { glslVertex: input.glslVertex }),
    ...(input.wgslVertex === undefined ? {} : { wgslVertex: input.wgslVertex }),
    ...(input.glslNormal === undefined ? {} : { glslNormal: input.glslNormal }),
    ...(input.wgslNormal === undefined ? {} : { wgslNormal: input.wgslNormal }),
    ...(input.normalRoughness === true ? { normalRoughness: true } : {}),
    ...(input.objectSpace === true ? { objectSpace: true } : {}),
    ...(textures.length === 0 ? {} : { textures: Object.seal([...textures]) as (Texture3D | TextureArray3D)[] }),
    uniforms
  });
}
/** How a material is lit: not at all, Lambert, Phong, physically based, toon, or by a matcap. */
export type Shading3D = 'unlit' | 'lambert' | 'phong' | 'standard' | 'toon' | 'matcap';
/** Which sides of a material's triangles are drawn. */
export type Side3D = 'front' | 'back' | 'double';
/** How a material's alpha is used: ignored, cut at a threshold, or blended. */
export type AlphaMode3D = 'opaque' | 'mask' | 'blend';
/** How a material's color mixes with what is behind it. */
export type Blending3D = 'normal' | 'additive' | 'multiply' | 'premultiplied';

/** A color as 0xRRGGBB sRGB hex or linear RGB components. */
export type ColorInput3D = number | readonly [number, number, number];

/** A material to make: its color and maps, its sides and alpha, its blending and depth, and its emission, normals and occlusion. */
export interface MaterialOptions3D {
  readonly name?: string;
  readonly color?: ColorInput3D;
  readonly opacity?: number;
  readonly map?: Texture3D;
  readonly side?: Side3D;
  readonly alphaMode?: AlphaMode3D;
  readonly alphaCutoff?: number;
  /** Anything but 'normal' also makes 'blend' the default `alphaMode`. */
  readonly blending?: Blending3D;
  readonly depthTest?: boolean;
  readonly depthWrite?: boolean;
  readonly vertexColors?: boolean;
  readonly fog?: boolean;
  readonly toneMapped?: boolean;
  readonly emissive?: ColorInput3D;
  readonly emissiveIntensity?: number;
  readonly emissiveMap?: Texture3D;
  readonly normalMap?: Texture3D;
  readonly normalScale?: number;
  /** The green of `normalMap` points against increasing `v`. See `Material3D.invertNormalMapY`. */
  readonly invertNormalMapY?: boolean;
  readonly occlusionMap?: Texture3D;
  readonly occlusionStrength?: number;
  readonly flatShading?: boolean;
  readonly wireframe?: boolean;
}
/** A Phong material's specular color and shininess. */
export interface PhongMaterialOptions3D extends MaterialOptions3D {
  readonly specular?: ColorInput3D;
  readonly shininess?: number;
}
/** A physically based material's metalness and roughness, and how much the environment lights it. */
export interface StandardMaterialOptions3D extends MaterialOptions3D {
  readonly metallic?: number;
  readonly roughness?: number;
  /** Roughness in G and metallic in B, as in glTF. */
  readonly metallicRoughnessMap?: Texture3D;
  readonly environmentIntensity?: number;
}
/** A sprite material: whether sprites shrink with distance, and their rotation. */
export interface SpriteMaterialOptions3D extends MaterialOptions3D {
  /** Keep a constant on-screen size regardless of distance. */
  readonly sizeAttenuation?: boolean;
  /** Rotation about the view axis in radians. */
  readonly rotation?: number;
}

/** Writes a color into a float array as red, green and blue. */
export function setColor3D(out: Float32Array, input: ColorInput3D): Float32Array {
  if (typeof input === 'number') colorFromHex(out, input);
  else if (Array.isArray(input) && input.length === 3 && input.every(Number.isFinite)) {
    out[0] = input[0]!;
    out[1] = input[1]!;
    out[2] = input[2]!;
  } else throw new World3DError('WORLD3D_INPUT_INVALID', 'color');
  return out;
}

/**
 * One material class carries the superset of surface parameters; `shading`
 * selects the lighting model. Assign fields freely and call touch() when a
 * change alters shader features (maps added or removed, alpha mode, side).
 * Scalar and color edits take effect on the next draw without touch().
 */
export class Material3D extends Resource3D {
  readonly shading: Shading3D;
  readonly color = new Float32Array([1, 1, 1]);
  opacity = 1;
  map: Texture3D | undefined;
  side: Side3D = 'front';
  alphaMode: AlphaMode3D = 'opaque';
  /** Fragments below this alpha are discarded in 'mask' mode. */
  alphaCutoff = 0.5;
  /** How a blended fragment combines with what is behind it. Used only when `alphaMode` is 'blend'. */
  blending: Blending3D = 'normal';
  /**
   * Test fragments against depth where the material is drawn. Off, the material neither tests nor writes depth there,
   * whatever `depthWrite` says, on both renderers. Shadow maps do not read it: a caster always tests and writes depth.
   */
  depthTest = true;
  /** Write depth where the material is drawn with `depthTest` on. Shadow maps always write. */
  depthWrite = true;
  /** Multiply the base color by the geometry's `color` attribute. */
  vertexColors = false;
  fog = true;
  /**
   * false leaves the renderer's tone curve out. While post-processing is on, such a draw is made after the chain,
   * over the finished picture, so bloom and grading leave it alone too; an opaque or cutout one without a depth test,
   * like an underlay screen layer, stays in the scene beneath what follows it and passes through the chain.
   */
  toneMapped = true;
  visible = true;
  readonly emissive = new Float32Array([0, 0, 0]);
  emissiveIntensity = 1;
  emissiveMap: Texture3D | undefined;
  normalMap: Texture3D | undefined;
  normalScale = 1;
  /**
   * Turns the green of `normalMap` round. false: green points along increasing `v`, which suits the usual map with green
   * up the picture on the shapes made here, whose `v` runs up. true: against increasing `v`, for a map with green down
   * the picture on those shapes, or with green up it where `v` runs down, as in glTF; `loadGltf3D` sets it. With the
   * wrong one, bumps lit from above look like dents. On a geometry with a `tangent` attribute green follows the
   * handedness in its `w`, and true turns that round.
   */
  invertNormalMapY = false;
  occlusionMap: Texture3D | undefined;
  occlusionStrength = 1;
  flatShading = false;
  wireframe = false;
  // Phong
  readonly specular = new Float32Array([0.07, 0.07, 0.07]);
  shininess = 30;
  /** Optional fragment hook. Call touch() after assigning a different shader. */
  shader: CustomShader3D | undefined;
  /**
   * @internal What one of the engine's own material factories adds to the WebGPU shader. WebGL2 leaves it out. Call
   * touch() after assigning another program.
   */
  extension: MaterialExtension3D | undefined;
  /**
   * Baked lighting added to the indirect light of lit materials. It is sampled
   * with the texture's `channel`, normally 1 for a second, non-overlapping UV set.
   */
  lightMap: Texture3D | undefined;
  lightMapIntensity = 1;
  /**
   * A mirror image of the scene for a flat reflective surface on a standard
   * material, normally the texture of a PlanarReflection3D. It is read at
   * the pixel's own place on screen, so the mesh needs no coordinates for
   * it, and it takes the place of the environment map's reflection.
   */
  reflectionMap: Texture3D | undefined;
  reflectionStrength = 1;
  /** How far the surface normal pushes the mirror image sideways, as a share of the screen. */
  reflectionDistortion = 0.02;
  // These opt-in shader choices share one field. Invalidate both renderers' per-material variants only on a change.
  #optics = 0;
  #setOptic(bit: number, enabled: boolean): void {
    const next = enabled ? this.#optics | bit : this.#optics & ~bit;
    if (next !== this.#optics) {
      this.#optics = next;
      this.touch();
    }
  }
  /** On a standard material, multiply the planar reflection by the fragment hook's alpha. Off by default. */
  get reflectionMask(): boolean {
    return (this.#optics & 1) !== 0;
  }
  set reflectionMask(enabled: boolean) {
    this.#setOptic(1, enabled);
  }
  /** Soften a standard material's planar reflection with five samples spread by roughness. Off by default. */
  get reflectionBlur(): boolean {
    return (this.#optics & 2) !== 0;
  }
  set reflectionBlur(enabled: boolean) {
    this.#setOptic(2, enabled);
  }
  /**
   * For transmission with scene depth (positive softness), fall back to the unshifted pixel when refraction
   * would bring nearer geometry in front of the surface into view. Off by default.
   */
  get refractionDepthTest(): boolean {
    return (this.#optics & 4) !== 0;
  }
  set refractionDepthTest(enabled: boolean) {
    this.#setOptic(4, enabled);
  }
  /**
   * For blended materials such as particles and haze: the distance over which
   * the surface fades out where it comes close to the solid geometry behind
   * it, instead of ending in a hard line. 0 turns the fade off.
   */
  softness = 0;
  /**
   * Ground layers blended by a weight map, for terrain: up to four tiling
   * textures, each shown where its channel of `weights` (R, G, B, A) is
   * strong. Weights are read with the mesh's coordinates as they are and
   * layers with those coordinates times their `repeat`. The layers take
   * the texture slots of map, emissiveMap, occlusionMap, metallicRoughnessMap
   * and lightMap, so leave those unset. Call touch() after assigning.
   */
  splat:
    | { readonly weights: Texture3D; readonly layers: readonly Texture3D[]; readonly repeat: readonly number[] }
    | undefined;
  /** Strength, 0 to 1, of a soft rim lobe for cloth and velvet on a standard material. */
  sheen = 0;
  readonly sheenColor = new Float32Array([1, 1, 1]);
  sheenRoughness = 0.5;
  /**
   * How much light passes through a standard material, 0 to 1, as for glass.
   * What lies behind is drawn first and then seen through the surface,
   * tinted by its color and blurred by its roughness. Such a material is
   * drawn with the transparent objects whatever its alphaMode; other
   * see-through and transparent objects behind it do not show through.
   */
  transmission = 0;
  /** Index of refraction for transmission: 1 does not bend light, 1.5 is glass, 1.33 water. */
  ior = 1.5;
  /** How far, in world units, light travels inside a transmitting object. Zero means a thin sheet that does not bend the view. */
  thickness = 0;
  /** Color white light takes on after travelling `attenuationDistance` inside a transmitting object. */
  readonly attenuationColor = new Float32Array([1, 1, 1]);
  attenuationDistance = Infinity;
  /** Strength, 0 to 1, of a clear lacquer layer over a standard material (car paint, varnish). */
  clearcoat = 0;
  clearcoatRoughness = 0.1;
  /** Number of light bands for toon shading. */
  toonSteps = 3;
  // Standard (metallic-roughness PBR)
  metallic = 0;
  roughness = 1;
  metallicRoughnessMap: Texture3D | undefined;
  environmentIntensity = 1;
  // Sprite and point rendering
  billboard = false;
  /** Treat vertex positions as normalized device coordinates; used by full-screen layers. */
  screenSpace = false;
  sizeAttenuation = true;
  rotation = 0;
  pointSize = 1;
  /** Polygon offset to resolve coplanar decals: [factor, units]. */
  polygonOffset: readonly [number, number] | undefined;

  constructor(shading: Shading3D, options: MaterialOptions3D = {}) {
    super();
    this.shading = shading;
    this.name = options.name ?? '';
    if (options.color !== undefined) setColor3D(this.color, options.color);
    if (options.emissive !== undefined) setColor3D(this.emissive, options.emissive);
    this.opacity = options.opacity ?? 1;
    this.map = options.map;
    this.side = options.side ?? 'front';
    // Additive, multiply and premultiplied blending only take effect in the blended pass, so asking for one
    // is asking for that pass.
    this.alphaMode =
      options.alphaMode ?? (this.opacity < 1 || (options.blending ?? 'normal') !== 'normal' ? 'blend' : 'opaque');
    this.alphaCutoff = options.alphaCutoff ?? 0.5;
    this.blending = options.blending ?? 'normal';
    this.depthTest = options.depthTest ?? true;
    this.depthWrite = options.depthWrite ?? this.alphaMode !== 'blend';
    this.vertexColors = options.vertexColors ?? false;
    this.fog = options.fog ?? true;
    this.toneMapped = options.toneMapped ?? true;
    this.emissiveIntensity = options.emissiveIntensity ?? 1;
    this.emissiveMap = options.emissiveMap;
    this.normalMap = options.normalMap;
    this.normalScale = options.normalScale ?? 1;
    this.invertNormalMapY = options.invertNormalMapY ?? false;
    this.occlusionMap = options.occlusionMap;
    this.occlusionStrength = options.occlusionStrength ?? 1;
    this.flatShading = options.flatShading ?? false;
    this.wireframe = options.wireframe ?? false;
  }
  /** True when the material must be drawn in the sorted transparent pass. */
  get isTransparent(): boolean {
    return this.alphaMode === 'blend';
  }
  setColor(color: ColorInput3D): this {
    setColor3D(this.color, color);
    return this;
  }
  setEmissive(color: ColorInput3D): this {
    setColor3D(this.emissive, color);
    return this;
  }
  /** Independent copy sharing texture references. */
  clone(): Material3D {
    const copy = new Material3D(this.shading);
    copy.#optics = this.#optics;
    const skip = new Set(['id', 'shading', 'color', 'emissive', 'specular', 'sheenColor', 'attenuationColor']);
    for (const key of Object.keys(this) as (keyof Material3D)[]) {
      if (!skip.has(key)) (copy as unknown as Record<string, unknown>)[key] = this[key];
    }
    copy.color.set(this.color);
    copy.emissive.set(this.emissive);
    copy.specular.set(this.specular);
    copy.sheenColor.set(this.sheenColor);
    copy.attenuationColor.set(this.attenuationColor);
    const extension = this.extension;
    if (extension)
      copy.extension = {
        program: extension.program,
        uniforms: extension.uniforms.slice(),
        textures: { ...extension.textures }
      };
    return copy;
  }
}

/** Constant color, unaffected by lights. */
export function createUnlitMaterial3D(options: MaterialOptions3D = {}): Material3D {
  return new Material3D('unlit', options);
}
/** Diffuse-only lighting; the cheapest lit model. */
export function createLambertMaterial3D(options: MaterialOptions3D = {}): Material3D {
  return new Material3D('lambert', options);
}
/** Diffuse plus Blinn-Phong specular highlights. */
export function createPhongMaterial3D(options: PhongMaterialOptions3D = {}): Material3D {
  const material = new Material3D('phong', options);
  if (options.specular !== undefined) setColor3D(material.specular, options.specular);
  material.shininess = options.shininess ?? 30;
  return material;
}
/** Cel shading: diffuse light quantized into `steps` flat bands. */
export function createToonMaterial3D(options: MaterialOptions3D & { readonly steps?: number } = {}): Material3D {
  const material = new Material3D('toon', options);
  material.toonSteps = Math.max(1, Math.floor(options.steps ?? 3));
  return material;
}
/**
 * Lighting baked into a sphere image: the surface color is looked up by the
 * view-space normal, so no lights are needed. The image is held in `emissiveMap`.
 */
export function createMatcapMaterial3D(options: MaterialOptions3D & { readonly matcap: Texture3D }): Material3D {
  const material = new Material3D('matcap', options);
  material.emissiveMap = options.matcap;
  return material;
}
/**
 * A standard material set up as glass: smooth and see-through, with
 * reflections kept. Give it a `thickness` to bend the view like a solid block.
 */
export function createGlassMaterial3D(
  options: StandardMaterialOptions3D & {
    readonly transmission?: number;
    readonly ior?: number;
    readonly thickness?: number;
  } = {}
): Material3D {
  const material = createStandardMaterial3D({ roughness: 0.05, metallic: 0, ...options });
  material.transmission = options.transmission ?? 1;
  material.ior = options.ior ?? 1.5;
  material.thickness = options.thickness ?? 0;
  return material;
}
/** Physically based metallic-roughness model, matching glTF 2.0 materials. */
export function createStandardMaterial3D(options: StandardMaterialOptions3D = {}): Material3D {
  const material = new Material3D('standard', options);
  material.metallic = options.metallic ?? 0;
  material.roughness = options.roughness ?? 1;
  material.metallicRoughnessMap = options.metallicRoughnessMap;
  material.environmentIntensity = options.environmentIntensity ?? 1;
  return material;
}

/** Standard shading profiles for textured characters and outdoor scenes. */
export type MaterialPreset3D = 'skin' | 'hair' | 'cloth' | 'wetGround';
/** Every profile accepts a standard material's textures, tint and scalar overrides. */
export interface MaterialPresetOptions3D extends StandardMaterialOptions3D {
  /** For wetGround only. Zero is dry, one is a continuous film of water (the default). */
  readonly wetness?: number;
  /** An optional existing planar reflection for wetGround. The preset does not schedule a mirror pass. */
  readonly reflectionMap?: Texture3D;
}
/**
 * A standard material with tuned lobes and no additional shader, pass or texture allocation.
 * Surface colour and features such as normal maps come from the caller's existing assets.
 */
export function createMaterialPreset3D(kind: MaterialPreset3D, options: MaterialPresetOptions3D = {}): Material3D {
  if (kind !== 'wetGround' && (options.wetness !== undefined || options.reflectionMap !== undefined))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'ground-only material options');
  switch (kind) {
    case 'skin':
      // A broad, restrained highlight instead of a coat over the face. Leave the artist's skin tone intact.
      return createStandardMaterial3D({
        roughness: 0.63,
        normalScale: 0.55,
        occlusionStrength: 0.65,
        environmentIntensity: 0.65,
        ...options
      });
    case 'hair': {
      // Cutout cards write depth, including where layers of hair overlap.
      const material = createStandardMaterial3D({
        side: 'double',
        alphaMode: 'mask',
        alphaCutoff: 0.42,
        roughness: 0.38,
        environmentIntensity: 0.8,
        ...options
      });
      material.sheen = 0.19;
      material.sheenRoughness = 0.28;
      setColor3D(material.sheenColor, [0.9, 0.92, 1]);
      return material;
    }
    case 'cloth': {
      const material = createStandardMaterial3D({ roughness: 0.82, normalScale: 0.85, ...options });
      material.sheen = 0.34;
      material.sheenRoughness = 0.76;
      setColor3D(material.sheenColor, [1, 0.94, 0.88]);
      return material;
    }
    case 'wetGround': {
      const wet = options.wetness ?? 1;
      if (!Number.isFinite(wet) || wet < 0 || wet > 1) throw new World3DError('WORLD3D_INPUT_INVALID', 'wetness');
      const material = createStandardMaterial3D({
        roughness: 0.86 - 0.54 * wet,
        normalScale: 1 - 0.3 * wet,
        ...options
      });
      // Water darkens the diffuse layer, softens small bumps and catches a second, sharper dielectric highlight.
      for (let i = 0; i < 3; i++) material.color[i] = material.color[i]! * (1 - 0.36 * wet);
      material.clearcoat = 0.72 * wet;
      material.clearcoatRoughness = 0.4 - 0.27 * wet;
      if (wet > 0 && options.reflectionMap !== undefined) {
        material.reflectionMap = options.reflectionMap;
        material.reflectionStrength = 0.65 * wet;
        material.reflectionDistortion = 0.014 * wet;
      }
      return material;
    }
    default:
      throw new World3DError('WORLD3D_INPUT_INVALID', 'material preset');
  }
}
/** Camera-facing unlit quad material for Sprite3D. */
export function createSpriteMaterial3D(options: SpriteMaterialOptions3D = {}): Material3D {
  const material = new Material3D('unlit', { alphaMode: 'blend', side: 'double', ...options });
  material.billboard = true;
  material.sizeAttenuation = options.sizeAttenuation ?? true;
  material.rotation = options.rotation ?? 0;
  return material;
}
