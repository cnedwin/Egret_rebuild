// SPDX-License-Identifier: Apache-2.0
// What the scene pass of a post-processed WebGPU frame can write beside its color: surfaces for effects that light or
// blur by them, and how far they moved on screen. A pass that writes neither is made as it always was.
import { defineShaderExtension3D, type ShaderExtension3D } from '../../rendering/world3d/MaterialExtension3D.js';
import type { Material3D } from '../../rendering/world3d/Material3D.js';
import type { Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import type { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { GpuParticles3D } from '../../rendering/world3d/GpuParticles3D.js';
import { placeOf3D } from '../../rendering/world3d/winding3D.js';

/**
 * Bits of `outputs`. A pass has the first two. A draw has those it writes, or in their place the two that wipe out what
 * an opaque surface behind it wrote, where it has nothing to say itself.
 */
export const SCENE_OUTPUTS_3D = Object.freeze({
  /**
   * World normal folded into rg by its octahedron, roughness in the upper six of the ten bits of b. The lower four hold
   * how much of its surroundings' reflection the material shows, by its occlusion and environmentIntensity; b as a whole
   * is the roughness to within 1/64. The two bits of a hold 0 where nothing was written, 2/3 for a dielectric and 1 for
   * a metal. Attachment 1.
   */
  normal: 1,
  /** The part of the screen a point moved since the last frame, x right and y down, without jitter. Attachment 2. */
  velocity: 2,
  noNormal: 4,
  noVelocity: 8
} as const);
/** Formats and clear values of attachments 1 and 2. A cleared pixel says that no surface wrote it. */
export const SCENE_OUTPUT_TARGETS_3D: readonly { readonly format: GPUTextureFormat; readonly clear: GPUColor }[] = [
  { format: 'rgb10a2unorm', clear: [0, 0, 0, 0] },
  { format: 'rg16float', clear: [4, 4, 0, 0] }
];

/** Carries the two places on screen. Last, so that whatever moved `world` and `previousWorld` before it counts. */
export const VELOCITY_EXTENSION_3D: ShaderExtension3D = defineShaderExtension3D({
  key: 'egret.velocity',
  order: 1000,
  wgsl: {
    varyings: '@location(8) currentClip: vec4f,\n    @location(9) previousClip: vec4f,',
    vertexOutput: /* wgsl */ `output.currentClip = frameExt.viewProjection * world;
        output.previousClip = frameExt.previousViewProjection * previousWorld;`
  }
});

/** The same for a picture laid on the screen: it stays there however the camera moves, and is sampled as the rest is. */
export const SCREEN_VELOCITY_EXTENSION_3D: ShaderExtension3D = defineShaderExtension3D({
  key: 'egret.velocity.screen',
  order: 1000,
  wgsl: {
    varyings: VELOCITY_EXTENSION_3D.wgsl.varyings!,
    vertexOutput: /* wgsl */ `output.clip += vec4f(frameExt.jitter.xy * output.clip.w, 0.0, 0.0);
        output.currentClip = vec4f(0.0, 0.0, 0.0, 1.0);
        output.previousClip = output.currentClip;`
  }
});

/**
 * The outputs of a draw in a pass that wants some. `placed` says that an extension of the draw gives `previousWorld`.
 * What turns to the camera or follows a path in its shader has no last place the renderer knows: its pixels say that
 * nothing was written, and are taken to move with the camera alone.
 */
export function drawOutputs3D(wanted: number, mesh: Mesh3D, material: Material3D, placed: boolean): number {
  if (wanted === 0) return 0;
  const O = SCENE_OUTPUTS_3D,
    clear = material.isTransparent || material.transmission > 0;
  if (material.screenSpace) return clear ? 0 : wanted & O.velocity;
  if (!material.depthWrite || !material.depthTest) return 0;
  // What is seen through is not a surface, and what lies behind it keeps its own. Water and glass that put their own
  // depth there would give the ground's normal to a place that is not on the ground.
  if (clear) return (wanted & O.normal) === 0 ? 0 : O.noNormal;
  const lit = material.shading !== 'unlit' && material.shading !== 'matcap',
    known = placed || !(material.billboard || mesh instanceof GpuParticles3D);
  return (
    ((wanted & O.normal) === 0 ? 0 : lit ? O.normal : O.noNormal) |
    ((wanted & O.velocity) === 0 ? 0 : known ? O.velocity : O.noVelocity)
  );
}

/** Where the meshes of one view were in the last frame. */
export class MotionHistory3D {
  #places = new WeakMap<Mesh3D, { now: Float32Array; last: Float32Array; frame: number }>();
  #frame = 0;
  /** Another frame of the view begins. */
  next(): void {
    this.#frame++;
  }
  #at(mesh: Mesh3D): { now: Float32Array; last: Float32Array; frame: number } {
    let entry = this.#places.get(mesh);
    if (entry?.frame === this.#frame) return entry;
    if (!entry) this.#places.set(mesh, (entry = { now: new Float32Array(16), last: new Float32Array(16), frame: -1 }));
    const now = entry.last;
    now.set(placeOf3D(mesh));
    entry.last = entry.now;
    entry.now = now;
    // A mesh that the last frame did not draw appears where it is; it has not moved there.
    if (entry.frame !== this.#frame - 1) entry.last.set(now);
    entry.frame = this.#frame;
    return entry;
  }
  /** The matrix that placed the mesh in the last frame. */
  previous(mesh: Mesh3D): Float32Array {
    return this.#at(mesh).last;
  }
  /** Whether it was elsewhere in the last frame. */
  moved(mesh: Mesh3D): boolean {
    const { now, last } = this.#at(mesh);
    for (let i = 0; i < 16; i++) if (now[i] !== last[i]) return true;
    return false;
  }
}

/** Move what the matrix at `offset` projects by (x, y) of clip space. */
export function jitterProjection3D(matrices: Float32Array, offset: number, x: number, y: number): void {
  for (let column = offset; column < offset + 16; column += 4) {
    matrices[column]! += x * matrices[column + 3]!;
    matrices[column + 1]! += y * matrices[column + 3]!;
  }
}

/** One value for each view: a camera together with what its picture goes into, the canvas when undefined. */
export class ViewMemory3D<T> {
  #canvas = new WeakMap<Camera3D, T>();
  #targets = new WeakMap<RenderTarget3D, WeakMap<Camera3D, T>>();
  constructor(private readonly make: () => T) {}
  get(camera: Camera3D, target: RenderTarget3D | undefined): T {
    let views = target ? this.#targets.get(target) : this.#canvas;
    if (!views) this.#targets.set(target!, (views = new WeakMap()));
    let value = views.get(camera);
    if (!value) views.set(camera, (value = this.make()));
    return value;
  }
  clear(): void {
    this.#canvas = new WeakMap();
    this.#targets = new WeakMap();
  }
}
