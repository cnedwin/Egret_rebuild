// SPDX-License-Identifier: Apache-2.0
// How a capability of the whole scene, such as light probes or wet weather, takes part in WebGPU rendering: it adds
// one shader extension to the draws of the views it is active in, and fills its part of `frameExt`. Internal. WebGL2
// draws the scene without them.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import type { ShaderExtension3D } from '../../rendering/world3d/MaterialExtension3D.js';
import type { Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import type { DistantLights3D } from '../../rendering/world3d/IndirectLight3D.js';
import { IndirectLightPass3D } from './indirectLight3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import type { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';
import type { ShaderFeatures3D } from './wgsl3D.js';

/** The view about to be drawn. One object is refilled for every view, so keep nothing of it but the scene's own. */
export interface SceneView3D {
  readonly device: GPUDevice;
  readonly memory: WebGPUMemoryTracker3D;
  readonly scene: Scene3D;
  readonly camera: Camera3D;
  /** The picture the player sees, and not a mirror image or a target the game draws for itself. */
  readonly main: boolean;
  /** The lights without a place that shine on the view. */
  readonly lights: DistantLights3D;
  /** The floats of `frameExt`, already holding what the renderer knows; FRAME_EXT_OFFSETS_3D names the places. */
  readonly frameExt: Float32Array;
}

/** The buffer of one draw, or undefined for zeros. Called for every draw, without a `this`: keep the buffer while it holds. */
export type DrawDataSource3D = (mesh: Mesh3D, frame: number) => GPUBuffer | undefined;

/**
 * Draws the scene as it is into a half-float target: without the post-processing, viewport and exposure of the
 * picture the game asked for. Gives the finished image, or undefined when nothing could be drawn.
 */
export type DrawOwnView3D = (scene: Scene3D, camera: Camera3D, target: RenderTarget3D) => GPUTextureView | undefined;

export interface SceneExtension3D {
  /** Its name in `info.features` of a picture it took part in. */
  readonly key: string;
  /**
   * What it adds to the draws, if anything. It may not have uniforms, textures or draw data of its own: what it reads
   * is in `frameExt` and the bindings below.
   */
  readonly extension?: ShaderExtension3D;
  /** Whether a view is drawn with it. Asked for every view, before anything of the view is drawn: keep it cheap. */
  active(scene: Scene3D, camera: Camera3D): boolean;
  /** False while it takes part only to keep the shaders as they are, and so has nothing to report. */
  adds?(scene: Scene3D): boolean;
  /** Which draws of such a view get the extension. Without it, all of them; asked once for each kind of pipeline. */
  applies?(features: ShaderFeatures3D): boolean;
  /**
   * Called for each view it is active in, before the view's passes are encoded: make or upload what the view reads,
   * and write its part of `view.frameExt`. Work it submits here runs before the view.
   */
  prepare?(view: SceneView3D): void;
  /**
   * Called before each picture the game asks for, with nothing being encoded: the place to draw and submit views of
   * its own. Mirror images and those views themselves do not ask. Keep it cheap for a scene that has no use for it.
   */
  before?(scene: Scene3D, draw: DrawOwnView3D): void;
  /** A camera and a target like those `before` draws with, if it will, to compile pipelines for ahead of time. */
  ownView?(scene: Scene3D): { readonly camera: Camera3D; readonly target: RenderTarget3D } | undefined;
  /** `probeData` in WGSL: read-only storage of vec4f, for fragments. One active extension may give it. */
  storage?(): GPUBuffer | undefined;
  /** `reflectionProbes` in WGSL: a view of dimension cube-array. One active extension may give it. */
  cubeArray?(): GPUTextureView | undefined;
  /** `previousData` in WGSL: read-only storage of vec4f, for vertices. One active extension may give it. */
  previous?(): GPUBuffer | undefined;
  /** Storage of single draws, by the names under `drawData` in the extensions of materials. Read while inactive too. */
  readonly drawData?: Readonly<Record<string, DrawDataSource3D>>;
  /** The device is gone, and every object made on it: forget them without destroying them. */
  forgetDevice(): void;
  /** The renderer is disposed of: release what was made, through the same memory tracker. */
  dispose(): void;
}

/**
 * One line for each capability; a renderer makes its own of each and asks them in this order, at most thirty. A
 * constructor makes no GPU object: the first `prepare` does. WEBGPU_ONLY_3D takes a line for each as well.
 */
export const SCENE_EXTENSIONS_3D: (() => SceneExtension3D)[] = [() => new IndirectLightPass3D()];
