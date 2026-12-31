// SPDX-License-Identifier: Apache-2.0
// The engine's own post effects: what one is, what it is given while a WebGPU frame is post-processed, and the list
// of them. An effect lives in a file of its own, whose settings offer it when a game makes them. Not exported to
// applications.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import type { PostPartWebGL23D } from './postPartWebGL23D.js';
import type { PostProcessSettings3D } from './post3D.js';
import type { PostPassStage3D } from './postPass3D.js';
import { FRAME_OFFSETS_3D } from './frame3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

/**
 * Where an effect stands. `temporal` lies between `scene` and `hdr`: it takes the picture at the size the scene was
 * drawn and gives it at the output's. One temporal effect runs, the first that is active; ambient occlusion and
 * `postProcess.custom` are then in the color before it, multisampling is off and FXAA is left out. `composite` draws
 * no picture: such an effect puts code into the pass that ends the chain, and is recorded after `hdr`, ahead of bloom.
 */
export type PostEffectStage3D = PostPassStage3D | 'temporal' | 'composite';

/** Code an effect puts into the composite, which keeps its program as it is while no effect does. */
export interface PostCompositePart3D {
  /** Names the code. A program is kept for each combination of keys. */
  readonly key: string;
  /**
   * `exposure` defines `fn exposure() -> f32`: the color is multiplied by it after `postProcess.custom` and before
   * `brightness` and the tone curve, and bloom picks what is bright by the result. `grade` defines
   * `fn gradeOf(c: vec3f) -> vec3f`, called with the tone mapped, sRGB encoded picture before the outline is drawn.
   */
  readonly place: 'exposure' | 'grade';
  /** What it binds, in order. */
  readonly bindings: readonly Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'>[];
  /** Declares those bindings in group 0 from `first` on, and defines the function. */
  wgsl(first: number): string;
  /** The same for WebGL2. Without it that backend leaves the effect out. */
  readonly webgl2?: PostPartWebGL23D;
}

/** A frame before its scene is drawn. */
export interface PostFrame3D {
  readonly settings: PostProcessSettings3D;
  readonly scene: Scene3D;
  /** Its matrices are up to date. */
  readonly camera: Camera3D;
  /** Stands for the view: this camera and what it draws into. A `WeakMap` or `forgetView` lets go of what hangs on it. */
  readonly view: object;
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  /** The view this scene is drawn over, without clearing: both pictures are one, so both are sampled alike. */
  readonly under: object | undefined;
  /** Write here where in a pixel the scene is sampled, in clip space. It starts at 0 each frame. */
  readonly jitter: Float32Array;
}
export type MutablePostFrame3D = { -readonly [K in keyof PostFrame3D]: PostFrame3D[K] };

/** What surrounds the scene, as its own surfaces are lit by it. The vectors are parts of the frame's block. */
export interface PostEnvironment3D {
  /** The scene's environment, or white without one, when `intensity` is 0. */
  readonly cube: GPUTextureView;
  readonly sampler: GPUSampler;
  /** The roughest level of the cube. */
  readonly lastMip: number;
  readonly intensity: number;
  /** Linear rgb. */
  readonly ambient: Float32Array;
  readonly hemisphereSky: Float32Array;
  readonly hemisphereGround: Float32Array;
  readonly fogColor: Float32Array;
  /** x: 0 none, 1 linear with near and far in y and z, 2 exponential squared with the density in y. */
  readonly fog: Float32Array;
  /** `probeData` and `reflectionProbes` of a scene that has an IndirectLight3D, whether or not it is switched on. */
  readonly probes: { readonly data: GPUBufferBinding; readonly pictures: GPUTextureView } | undefined;
}
type MutablePostEnvironment3D = { -readonly [K in keyof PostEnvironment3D]: PostEnvironment3D[K] };
/** The surroundings with the vectors of this frame block, which the renderer writes for each view. */
export function postEnvironment3D(frame: Float32Array): MutablePostEnvironment3D {
  const F = FRAME_OFFSETS_3D,
    vector = (at: number): Float32Array => frame.subarray(at, at + 4);
  return {
    cube: undefined!,
    sampler: undefined!,
    lastMip: 0,
    intensity: 0,
    ambient: vector(F.ambient),
    hemisphereSky: vector(F.hemisphereSky),
    hemisphereGround: vector(F.hemisphereGround),
    fogColor: vector(F.fogColor),
    fog: vector(F.fogParams),
    probes: undefined
  };
}

/** Makes an effect's pipelines before its first frame. `pipeline` is that of `PostContext3D`, and gives nothing yet. */
export interface PostWarmup3D {
  readonly device: GPUDevice;
  readonly settings: PostProcessSettings3D;
  /** Whether the surroundings will have `probes`. */
  readonly probes: boolean;
  /** Format of every surface `write()` gives. */
  readonly format: GPUTextureFormat;
  readonly seeThrough: boolean;
  pipeline(
    name: string,
    source: string,
    layout: GPUBindGroupLayout,
    format: GPUTextureFormat | readonly GPUTextureFormat[],
    blend?: GPUBlendState
  ): void;
}

/** One effect of one renderer. A constructor makes no GPU object: the first `record` or `warm` does. */
export interface PostEffect3D {
  /** Its name, also in `renderer.info.features`. */
  readonly key: string;
  readonly stage: PostEffectStage3D;
  /** Smaller runs first. Below 0 it runs before the application's passes of its stage, from 0 on after them. */
  readonly order: number;
  /** Whether these settings ask for it. Called several times a frame, by the app as well: read settings only. */
  active(settings: PostProcessSettings3D): boolean;
  /** Whether it can work with what this camera sees. Where it cannot it is `unavailable`, and the scene writes nothing for it. */
  fits?(camera: Camera3D): boolean;
  /** POST_NEEDS_3D bits. The scene is drawn with the normals and velocities some active effect or pass needs. */
  needs(settings: PostProcessSettings3D): number;
  /** For the `composite` stage: what it puts there. The same object for as long as the effect lives. */
  readonly composite?: PostCompositePart3D;
  /** Called while it is active, before the scene is drawn: the place to move the samples of a temporal effect. */
  prepare?(frame: PostFrame3D): void;
  /** Ask for the pipelines `record` will use with these settings, so that `preparePipelines` has them ready. */
  warm?(maker: PostWarmup3D): void;
  /** Encode it. Keep nothing of `context` past the call. */
  record(context: PostContext3D): void;
  /** A view is no longer drawn: let go of what hangs on it. `history()` does so by itself. */
  forgetView?(view: object): void;
  /** The device is gone: drop every GPU object without destroying it. The context's own caches are dropped already. */
  forgetDevice(): void;
  dispose(): void;
}

/** Two textures an effect fills by turns, one frame each, for one view. */
export interface PostHistory3D {
  /** What this view's last frame wrote. Holds nothing of use while `valid` is false. */
  readonly read: GPUTextureView;
  /** Draw this frame's here, all of it. */
  readonly write: GPUTextureView;
  /** False on the first frame, after a change of size or format, and after a frame that did not ask for it. */
  readonly valid: boolean;
}
/** A texture with smaller levels, each drawn into and read by itself, and all of them as one. */
export interface PostPyramid3D {
  readonly view: GPUTextureView;
  readonly mips: readonly GPUTextureView[];
}
export type PostResource3D = GPUTextureView | GPUSampler | GPUBufferBinding;

/**
 * What an effect is given: one object for the whole chain, changed between effects. Names passed to its methods belong
 * to the effect; two effects may use the same ones.
 */
export interface PostContext3D {
  readonly device: GPUDevice;
  readonly encoder: GPUCommandEncoder;
  readonly settings: PostProcessSettings3D;
  readonly scene: Scene3D;
  readonly camera: Camera3D;
  /** The same object that `prepare` was given. */
  readonly view: object;
  readonly environment: PostEnvironment3D;
  /** Makes the effect's own textures and buffers, category `post`, so that `renderer.memory` counts them. */
  readonly memory: WebGPUMemoryTracker3D;
  /** The picture so far. Linear light, or sRGB encoded in the `display` stage; alpha is the canvas's. */
  readonly color: GPUTextureView;
  /** Size of `color`. */
  readonly width: number;
  readonly height: number;
  /** Format of every surface `write()` gives. */
  readonly format: GPUTextureFormat;
  /** The alpha of the picture is seen: the scene has no background, and the canvas or target lies over something. */
  readonly seeThrough: boolean;
  /** Size the scene was drawn at, which is that of depth, normals and velocities. */
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  /** Inverse of the projection used to draw the depth texture. */
  readonly inverseProjection: Float32Array;
  /** Stored depth, 0 near and 1 far: `texture_depth_2d`. Of this frame's jitter, where there is one. */
  readonly depth: GPUTextureView;
  /**
   * World normal and roughness as the scene pass wrote them, or a texel that says "not written" where it was not asked
   * to. The functions of POST_SURFACE_WGSL_3D read both.
   */
  readonly normal: GPUTextureView;
  /** Movement on screen since the last frame, or a texel that says "not written". */
  readonly velocity: GPUTextureView;
  /** The frame's numbers, laid out as FRAME_EXT_OFFSETS_3D says, and the same in a uniform buffer. Read only. */
  readonly frame: Float32Array;
  readonly frameBuffer: GPUBufferBinding;
  /** Clamps to the edge; `linear` filters, `nearest` does not. */
  readonly linear: GPUSampler;
  readonly nearest: GPUSampler;
  /**
   * A surface of the picture's size and format to draw the new picture into. It becomes `color` for what follows once
   * `record` returns; in the `temporal` stage it has the output's size. An effect that only measures never calls it.
   */
  write(): GPUTextureView;
  /** Make a surface of the effect's own the picture, at the size `write()` would have, as history needs no copy. */
  replace(view: GPUTextureView): void;
  /** A texture shared by all views, for what one frame needs. It goes back after 60 frames without use. */
  scratch(name: string, width: number, height: number, format: GPUTextureFormat, storage?: boolean): GPUTextureView;
  /** The same with `levels` levels, each half the size of the one before, rounded down. */
  pyramid(name: string, width: number, height: number, format: GPUTextureFormat, levels: number): PostPyramid3D;
  /** Ask once a frame for each name, and write all of `write`. */
  history(name: string, width: number, height: number, format: GPUTextureFormat, storage?: boolean): PostHistory3D;
  /** Write numbers into a uniform buffer of the effect. One name holds one content a frame, whatever reads it. */
  uniform(name: string, data: Float32Array): GPUBufferBinding;
  /**
   * The bind group of these resources at bindings 0, 1, 2 and on. Groups are kept by name and made again only for
   * resources not seen lately, so that histories that take turns, and several views, make none.
   */
  group(name: string, layout: GPUBindGroupLayout, resources: readonly PostResource3D[]): GPUBindGroup;
  /**
   * A pipeline that draws one triangle over the target. `source` holds `fn fragmentMain(input: VertexOutput)`, marked
   * `@fragment`, with the position and top-down `uv`; the vertex stage is put in front of it. Kept by name. With several
   * formats it has as many targets, to be drawn in a pass of `beginPass`.
   */
  pipeline(
    name: string,
    source: string,
    layout: GPUBindGroupLayout,
    format: GPUTextureFormat | readonly GPUTextureFormat[],
    blend?: GPUBlendState
  ): GPURenderPipeline;
  /** Draw that triangle into `target`, whose old content is cleared unless `load`. Counted and timed as `label`. */
  fullscreen(
    label: string,
    pipeline: GPURenderPipeline,
    group: GPUBindGroup,
    target: GPUTextureView,
    width: number,
    height: number,
    load?: boolean
  ): void;
  /** A counted and timed render pass of any attachments, as for a pipeline of several formats. */
  beginPass(label: string, descriptor: GPURenderPassDescriptor, width: number, height: number): GPURenderPassEncoder;
  endPass(pass: GPURenderPassEncoder): void;
  /** What the effect's part of the composite binds this frame. Without this call the frame goes without the part. */
  compose(resources: readonly PostResource3D[]): void;
  /** A timed compute pass. Give it back to `endCompute`. */
  beginCompute(label: string): GPUComputePassEncoder;
  endCompute(pass: GPUComputePassEncoder): void;
}

/** What makes the settings of each effect, by their name in `postProcess`, in the order the effects stand. */
const MAKERS = {
  temporal: 'createTemporalAA3D',
  reflections: 'createScreenReflections3D',
  motionBlur: 'createMotionBlur3D',
  autoExposure: 'createAutoExposure3D',
  lut: 'createColorGrade3D'
} as const;
type EffectSetting = keyof typeof MAKERS;
const SETTINGS = Object.keys(MAKERS) as EffectSetting[];
const offered: EffectSetting[] = [];
/** The effects whose settings some game code has made; a renderer makes its own of each. */
export const POST_EFFECTS_3D: (() => PostEffect3D)[] = [];
/**
 * Called by the settings of an effect when one is made. The renderers do not name the effects: a game that never asks
 * for one is not given its code and shaders when it is bundled.
 */
export function offerPostEffect3D(setting: EffectSetting, make: () => PostEffect3D): void {
  if (offered.includes(setting)) return;
  const place = offered.filter(other => SETTINGS.indexOf(other) < SETTINGS.indexOf(setting)).length;
  offered.splice(place, 0, setting);
  POST_EFFECTS_3D.splice(place, 0, make);
}
/** A renderer's own effects. Those offered since the last look join them. */
export class PostEffectSet3D {
  readonly #made = new Map<() => PostEffect3D, PostEffect3D>();
  #list: readonly PostEffect3D[] = [];
  /** All of them, once the settings hold nothing that no effect would look at. */
  for(settings: PostProcessSettings3D): readonly PostEffect3D[] {
    for (const setting of SETTINGS)
      if (settings[setting] !== undefined && settings[setting] !== null && !offered.includes(setting))
        throw new World3DError(
          'WORLD3D_INPUT_INVALID',
          `postProcess.${setting} must come from ${MAKERS[setting]}, or be undefined`
        );
    if (this.#list.length !== POST_EFFECTS_3D.length)
      this.#list = POST_EFFECTS_3D.map(make => {
        let effect = this.#made.get(make);
        if (!effect) this.#made.set(make, (effect = make()));
        return effect;
      });
    return this.#list;
  }
  /** Those made so far. */
  get list(): readonly PostEffect3D[] {
    return this.#list;
  }
}
