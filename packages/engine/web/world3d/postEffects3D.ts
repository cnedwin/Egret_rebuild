// SPDX-License-Identifier: Apache-2.0
// The engine's own post effects: what one is, what it is given while a WebGPU frame is post-processed, and the list
// of them. An effect lives in a file of its own and has one line in POST_EFFECTS_3D. Not exported to applications.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import type { PostPassStage3D } from './postPass3D.js';

/**
 * Where an effect stands. `temporal` lies between `scene` and `hdr`: it takes the picture at the size the scene was
 * drawn and gives it at the output's. One temporal effect runs, the first that is active; ambient occlusion and
 * `postProcess.custom` are then in the color before it, multisampling is off and FXAA is left out.
 */
export type PostEffectStage3D = PostPassStage3D | 'temporal';

/** One effect of one renderer. A constructor makes no GPU object: the first `record` does. */
export interface PostEffect3D {
  /** Its name, also in `renderer.info.features`. */
  readonly key: string;
  readonly stage: PostEffectStage3D;
  /** Smaller runs first. Below 0 it runs before the application's passes of its stage, from 0 on after them. */
  readonly order: number;
  /** Whether these settings ask for it. Called several times a frame, by the app as well: read settings only. */
  active(settings: PostProcessSettings3D): boolean;
  /** POST_NEEDS_3D bits. The scene is drawn with the normals and velocities some active effect or pass needs. */
  needs(settings: PostProcessSettings3D): number;
  /** Encode it. Keep nothing of `context` past the call. */
  record(context: PostContext3D): void;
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
  /** The picture so far. Linear light, or sRGB encoded in the `display` stage; alpha is the canvas's. */
  readonly color: GPUTextureView;
  /** Size of `color`. */
  readonly width: number;
  readonly height: number;
  /** Format of every surface `write()` gives. */
  readonly format: GPUTextureFormat;
  /** Size the scene was drawn at, which is that of depth, normals and velocities. */
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  /** Stored depth, 0 near and 1 far: `texture_depth_2d`. Of this frame's jitter, where there is one. */
  readonly depth: GPUTextureView;
  /**
   * World normal and roughness as the scene pass wrote them, or a texel that says "not written" where it was not asked
   * to. The functions of POST_SURFACE_WGSL_3D read both.
   */
  readonly normal: GPUTextureView;
  /** Movement on screen since the last frame, or a texel that says "not written". */
  readonly velocity: GPUTextureView;
  /** The frame's numbers, laid out as POST_FRAME_3D says, and the same in a uniform buffer. Read only. */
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
   * `@fragment`, with the position and top-down `uv`; the vertex stage is put in front of it. Kept by name.
   */
  pipeline(
    name: string,
    source: string,
    layout: GPUBindGroupLayout,
    format: GPUTextureFormat,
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
  /** A timed compute pass. Give it back to `endCompute`. */
  beginCompute(label: string): GPUComputePassEncoder;
  endCompute(pass: GPUComputePassEncoder): void;
}

/** One line for each effect; a renderer makes its own of each. */
export const POST_EFFECTS_3D: (() => PostEffect3D)[] = [];
