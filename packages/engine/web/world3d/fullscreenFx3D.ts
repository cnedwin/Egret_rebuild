// SPDX-License-Identifier: Apache-2.0
// What the engine's full-screen effects (reflections, exposure, color table, motion blur) share: a pass that keeps
// what it draws with, on top of what the chain hands an effect.
import { FRAME_EXT_OFFSETS_3D } from './frameExt3D.js';
import type { PostContext3D, PostResource3D, PostWarmup3D } from './postEffects3D.js';

/** What a binding of an effect's shader is. `load` is a texture read texel by texel, which no filter is asked for. */
export type FxBinding3D = 'uniform' | 'storage' | 'texture' | 'load' | 'depth' | 'cube' | 'cubes' | 'sampler';
const ENTRIES: Readonly<Record<FxBinding3D, Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'>>> = {
  uniform: { buffer: {} },
  storage: { buffer: { type: 'read-only-storage' } },
  texture: { texture: {} },
  load: { texture: { sampleType: 'unfilterable-float' } },
  depth: { texture: { sampleType: 'depth' } },
  cube: { texture: { viewDimension: 'cube' } },
  cubes: { texture: { viewDimension: 'cube-array' } },
  sampler: { sampler: {} }
};
const FRAGMENT = 0x2;

/** One full-screen program of an effect. Binding `i` of its shader is of the kind `bindings[i]`. */
export class FxPass3D {
  #layout: GPUBindGroupLayout | undefined;
  constructor(
    /** Tells it from the effect's other programs. */
    readonly name: string,
    /** What a measured frame calls it. */
    readonly label: string,
    readonly wgsl: string,
    readonly bindings: readonly FxBinding3D[],
    readonly format: GPUTextureFormat
  ) {}
  private layout(device: GPUDevice): GPUBindGroupLayout {
    return (this.#layout ??= device.createBindGroupLayout({
      label: 'post/' + this.name,
      entries: this.bindings.map((kind, binding) => ({ binding, visibility: FRAGMENT, ...ENTRIES[kind] }))
    }));
  }
  /** The caller keeps the array of `resources`. A program drawn several times a frame names its groups apart. */
  draw(
    context: PostContext3D,
    output: GPUTextureView,
    width: number,
    height: number,
    resources: readonly PostResource3D[],
    group = this.name
  ): void {
    const layout = this.layout(context.device);
    context.fullscreen(
      this.label,
      context.pipeline(this.name, this.wgsl, layout, this.format),
      context.group(group, layout, resources),
      output,
      width,
      height
    );
  }
  warm(maker: PostWarmup3D): void {
    maker.pipeline(this.name, this.wgsl, this.layout(maker.device), this.format);
  }
  /** The device is gone. */
  forget(): void {
    this.#layout = undefined;
  }
}

/** Settings that can be told of a cut in the picture. */
interface Cuttable3D {
  /** How many cuts they were told of. */
  readonly cuts: number;
}
/** The cuts every view has drawn already, and of which settings: others start with a count of their own. */
export class SeenCuts3D {
  #views = new WeakMap<object, { of: Cuttable3D; cuts: number }>();
  /** Whether a cut is new to this view; the next call knows it. */
  take(view: object, settings: Cuttable3D): boolean {
    const seen = this.#views.get(view),
      { cuts } = settings;
    if (!seen) {
      this.#views.set(view, { of: settings, cuts });
      return cuts > 0;
    }
    const cut = cuts !== (seen.of === settings ? seen.cuts : 0);
    seen.of = settings;
    seen.cuts = cuts;
    return cut;
  }
  forget(view: object): void {
    this.#views.delete(view);
  }
  clear(): void {
    this.#views = new WeakMap();
  }
}

/** Where the numbers these effects read sit in the frame's block. */
export const FX_FRAME_3D = Object.freeze({
  viewProjection: FRAME_EXT_OFFSETS_3D.viewProjection,
  previousViewProjection: FRAME_EXT_OFFSETS_3D.previousViewProjection,
  inverseViewProjection: FRAME_EXT_OFFSETS_3D.inverseViewProjection,
  deltaSeconds: FRAME_EXT_OFFSETS_3D.time + 3
} as const);
