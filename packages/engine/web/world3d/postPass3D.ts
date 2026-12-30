// SPDX-License-Identifier: Apache-2.0
// Full-screen passes of the application, as many as it likes, in an order it sets. Each reads the picture so far and
// gives the next one. postPlan3D.ts puts them in order with the engine's own effects; the backends' chains draw them.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { Texture3D } from '../../rendering/world3d/Texture3D.js';
import type { CustomPost3D } from './post3D.js';

/**
 * Where in the chain a pass runs. `scene` sees the lit scene in linear light at the size it was drawn, before temporal
 * antialiasing and upscaling. `hdr` sees it in linear light at the output's size, before bloom. `display` sees the
 * finished picture, tone mapped and sRGB encoded, before FXAA.
 */
export type PostPassStage3D = 'scene' | 'hdr' | 'display';
/** What a pass reads besides the picture. */
export type PostPassInput3D = 'depth' | 'normal' | 'velocity';

/** The most a post pass takes: numbers in `uniforms` and in `data`, and textures. */
export const POST_PASS_LIMITS_3D = Object.freeze({ maxUniforms: 64, maxData: 1024, maxTextures: 2 } as const);

/** What an effect or pass needs of the scene, one bit each. */
export const POST_NEEDS_3D = Object.freeze({
  depth: 1,
  normal: 2,
  velocity: 4,
  /** Ambient occlusion and `postProcess.custom` are to be in the color already when the effect reads it. */
  settled: 8
} as const);

/** A post pass to make: its shader in the languages it is to run in, and where in the chain it stands. */
export interface PostPassOptions3D {
  /** Names the shader; letters, digits and most signs, without spaces. Passes with one key share one program. */
  readonly key: string;
  readonly stage: PostPassStage3D;
  /** Smaller runs first within its stage; equal orders run in the order of the list. Defaults to 0. */
  readonly order?: number;
  /** What it reads besides the picture. What its source calls for is added by itself. */
  readonly reads?: readonly PostPassInput3D[];
  /** `fn postPass(color: vec3f, uv: vec2f) -> vec3f`, for WebGPU. */
  readonly wgsl?: string;
  /** `vec3 postPass(vec3 color, vec2 uv)`, for WebGL2. */
  readonly glsl?: string;
  /** Up to 64 numbers, read as `params.custom[0..15]` in WGSL and `uPostCustom[0..15]` in GLSL, four to each. */
  readonly uniforms?: ArrayLike<number>;
  /**
   * Up to 1024 numbers more, for the tables, curves and lists of a pass. `postData(i)` gives four of them, from
   * `data[4 * i]` on, at full precision; past the end it gives zeros. The array itself is kept: write into it at any
   * time, and the next frame draws with it. Its length stays.
   */
  readonly data?: Float32Array;
  /** Up to two, read as `customTexture0` and `customTexture1`, in WGSL with `customTextureSampler`. */
  readonly textures?: readonly Texture3D[];
}
/** A full-screen pass for `renderer.postProcess.passes`. */
export interface PostPass3D {
  readonly key: string;
  readonly stage: PostPassStage3D;
  order: number;
  /** Set it false to skip the pass without taking it out of the list. */
  enabled: boolean;
  readonly reads: readonly PostPassInput3D[];
  readonly wgsl: string | undefined;
  readonly glsl: string | undefined;
  /** Written by the application at any time; the next frame draws with them. */
  readonly uniforms: Float32Array;
  /** The array given as `data`. */
  readonly data: Float32Array | undefined;
  /** Entries may be replaced with other textures; the number of them stays. */
  readonly textures: Texture3D[];
}

const invalid = (what: string): World3DError => new World3DError('WORLD3D_INPUT_INVALID', what);

/** The pass as the chains use it. Only the two factories below make one. */
export class PostPassNode3D implements PostPass3D {
  readonly kind = 'pass';
  enabled = true;
  /** Its name in `renderer.info.features`. */
  readonly feature: string;
  readonly needs: number;
  #order = 0;
  constructor(
    readonly key: string,
    readonly stage: PostPassStage3D,
    order: number,
    readonly reads: readonly PostPassInput3D[],
    readonly wgsl: string | undefined,
    readonly glsl: string | undefined,
    readonly uniforms: Float32Array,
    readonly textures: Texture3D[],
    /** The older hook this pass runs, in the program that hook was written for. */
    readonly custom: CustomPost3D | undefined,
    readonly data: Float32Array | undefined = undefined
  ) {
    this.feature = 'pass:' + key;
    let needs = 0;
    for (const input of reads) needs |= POST_NEEDS_3D[input];
    this.needs = needs;
    this.order = order;
  }
  get order(): number {
    return this.#order;
  }
  set order(value: number) {
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw invalid('order of post pass "' + this.key + '" must be a finite number');
    this.#order = value;
  }
}

const STAGES: readonly string[] = ['scene', 'hdr', 'display'];
const INPUTS: readonly PostPassInput3D[] = ['depth', 'normal', 'velocity'];
const CALLS: Readonly<Record<PostPassInput3D, RegExp>> = {
  depth: /\b(?:sceneDepth|rawDepth|viewPosition|worldPosition|cameraVelocity|depthTexture|uDepth)\b/,
  normal: /\b(?:sceneNormal|sceneRoughness)\b/,
  velocity: /\bsceneVelocity\b/
};

/** Whether a pass's source reads its `data`. The program then has a place for it. */
export const readsPostData3D = (source: string | undefined): boolean =>
  source !== undefined && /\bpostData\s*[(]/.test(source);

/** Makes a full-screen pass of your own shader, to be put into `renderer.postProcess.passes`. */
export function createPostPass3D(options: PostPassOptions3D): PostPass3D {
  if (typeof options !== 'object' || options === null) throw invalid('post pass options');
  const { key, stage, wgsl, glsl } = options;
  if (typeof key !== 'string' || key.length === 0 || /[\s|/]/.test(key))
    throw invalid('post pass key must be a name without spaces, "|" or "/"');
  if (!STAGES.includes(stage)) throw invalid('stage of post pass "' + key + '" must be scene, hdr or display');
  if (wgsl === undefined && glsl === undefined)
    throw invalid('post pass "' + key + '" needs a shader: wgsl for WebGPU, glsl for WebGL2, or both');
  for (const [name, source] of [
    ['wgsl', wgsl],
    ['glsl', glsl]
  ] as const)
    if (source !== undefined && (typeof source !== 'string' || !/\bpostPass\s*\(/.test(source)))
      throw invalid(name + ' of post pass "' + key + '" must define the function postPass');
  const asked = options.reads ?? [];
  if (!Array.isArray(asked) || asked.some(input => !INPUTS.includes(input)))
    throw invalid('reads of post pass "' + key + '" takes depth, normal and velocity');
  const text = (wgsl ?? '') + '\n' + (glsl ?? '');
  const reads = Object.freeze(INPUTS.filter(input => asked.includes(input) || CALLS[input].test(text)));
  const values = options.uniforms;
  if (values !== undefined && !(values.length <= POST_PASS_LIMITS_3D.maxUniforms))
    throw new World3DError('WORLD3D_BUDGET', 'post pass "' + key + '" takes at most 64 uniform numbers');
  // Always the full length, so that a number the shader reads later has a place to be written.
  const uniforms = new Float32Array(POST_PASS_LIMITS_3D.maxUniforms);
  if (values) uniforms.set(values);
  const { data } = options;
  if (data !== undefined && (!(data instanceof Float32Array) || data.length === 0))
    throw invalid('data of post pass "' + key + '" must be a Float32Array with at least one number');
  if (data && data.length > POST_PASS_LIMITS_3D.maxData)
    throw new World3DError('WORLD3D_BUDGET', 'post pass "' + key + '" takes at most 1024 numbers of data');
  if (!data && (readsPostData3D(wgsl) || readsPostData3D(glsl)))
    throw invalid('post pass "' + key + '" calls postData() and was given no data');
  const textures = options.textures ? [...options.textures] : [];
  if (textures.length > POST_PASS_LIMITS_3D.maxTextures)
    throw new World3DError('WORLD3D_BUDGET', 'post pass "' + key + '" takes at most 2 textures');
  if (textures.some(texture => !(texture instanceof Texture3D)))
    throw invalid('textures of post pass "' + key + '" must be Texture3D');
  return new PostPassNode3D(key, stage, options.order ?? 0, reads, wgsl, glsl, uniforms, textures, undefined, data);
}

/**
 * Makes a pass of the list out of a `createCustomPost3D` hook, the one an `createAtmosphere3D` carries as `post`
 * among them, so that it can stand in order with others and leaves `postProcess.custom` free. The hook keeps its own
 * uniforms: whoever wrote them, as `atmosphere.update()` does, goes on doing so. In the `scene` stage, the default, it
 * runs before bloom, where `postProcess.custom` runs after it.
 */
export function postPassFromCustom3D(
  custom: CustomPost3D,
  options: { readonly stage?: 'scene' | 'hdr'; readonly order?: number } = {}
): PostPass3D {
  if (typeof custom !== 'object' || custom === null || !(custom.uniforms instanceof Float32Array))
    throw invalid('postPassFromCustom3D takes what createCustomPost3D returned');
  if (custom.wgsl === undefined && custom.glsl === undefined)
    throw invalid('custom post "' + custom.key + '" has neither wgsl nor glsl');
  const stage = options.stage ?? 'scene';
  if (stage !== 'scene' && stage !== 'hdr')
    throw invalid('a custom post reads linear light: its stage must be scene or hdr');
  return new PostPassNode3D(
    custom.key,
    stage,
    options.order ?? 0,
    Object.freeze(['depth'] as const),
    custom.wgsl,
    custom.glsl,
    custom.uniforms,
    [],
    custom
  );
}
