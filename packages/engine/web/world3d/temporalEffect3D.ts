// SPDX-License-Identifier: Apache-2.0
// Temporal anti-aliasing and upscaling for WebGPU: the shift of the camera from frame to frame, and the effect that
// gathers the frames into one steady picture of the output's size.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { mat4Invert, mat4Multiply } from '../../rendering/world3d/math3D.js';
import type { PostContext3D, PostEffect3D, PostFrame3D, PostResource3D, PostWarmup3D } from './postEffects3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import { POST_NEEDS_3D } from './postPass3D.js';
import type { TemporalAA3D } from './temporal3D.js';
import {
  TEMPORAL_PARAMS_FLOATS_3D,
  TEMPORAL_RESOLVE_ALPHA_WGSL_3D,
  TEMPORAL_RESOLVE_WGSL_3D,
  TEMPORAL_SHARPEN_ALPHA_WGSL_3D,
  TEMPORAL_SHARPEN_WGSL_3D
} from './temporalShaders3D.js';

// ---- where the camera is shifted to ----------------------------------------------

/** The term `index` (from 1) of the van der Corput sequence in a base, from 0 to 1. */
function radicalInverse(index: number, base: number): number {
  let value = 0,
    share = 1 / base;
  for (let rest = index; rest > 0; rest = Math.floor(rest / base)) {
    value += (rest % base) * share;
    share /= base;
  }
  return value;
}
/** How many frames pass before the shifts repeat: about eight samples for every pixel of the output. */
export function temporalPhases3D(width: number, outputWidth: number): number {
  const ratio = Math.max(1, outputWidth / Math.max(1, width));
  return Math.min(64, Math.ceil(8 * ratio * ratio - 1e-6));
}
/**
 * The shift of the picture in frame `phase`, in pixels of the drawn size: x to the right and y down, each within half a
 * pixel. Halton points in bases 2 and 3, less their mean so that a whole round of them does not move the picture.
 */
export function temporalJitter3D(out: Float32Array, phase: number, phases: number): Float32Array {
  const index = (((Math.floor(phase) % phases) + phases) % phases) + 1;
  // The mean of the points 1..n; both sums are short enough to take again each frame.
  let meanX = 0,
    meanY = 0;
  for (let i = 1; i <= phases; i++) {
    meanX += radicalInverse(i, 2);
    meanY += radicalInverse(i, 3);
  }
  out[0] = radicalInverse(index, 2) - meanX / phases;
  out[1] = radicalInverse(index, 3) - meanY / phases;
  return out;
}
/**
 * The level-of-detail bias for textures drawn at `width` and shown at `outputWidth`: the picture then keeps the detail
 * of the output's size, and half a level more, which the shifted frames average.
 */
export function temporalMipBias3D(width: number, outputWidth: number): number {
  return Math.log2(Math.min(1, width / outputWidth)) - 0.5;
}

// ---- the effect -----------------------------------------------------------------

const FRAGMENT = 0x2;
const HISTORY: GPUTextureFormat = 'rgba16float',
  MEMORY: GPUTextureFormat = 'rg32uint',
  ALPHA: GPUTextureFormat = 'r16float';
const texture = (binding: number, sampleType: GPUTextureSampleType = 'float'): GPUBindGroupLayoutEntry => ({
  binding,
  visibility: FRAGMENT,
  texture: { sampleType }
});
/**
 * What the two passes are made of. With `alpha` they also gather how much of a pixel the scene covers, which a scene
 * without a background shows: its canvas or render target lies over something else.
 */
class TemporalKind {
  readonly suffix: string;
  readonly resolveWgsl: string;
  readonly sharpenWgsl: string;
  readonly formats: readonly GPUTextureFormat[];
  readonly #targets: { view: GPUTextureView; loadOp: 'clear'; storeOp: 'store' }[];
  readonly #pass: GPURenderPassDescriptor;
  #layouts: { device: GPUDevice; resolve: GPUBindGroupLayout; sharpen: GPUBindGroupLayout } | undefined;

  constructor(readonly alpha: boolean) {
    this.suffix = alpha ? '-alpha' : '';
    this.resolveWgsl = alpha ? TEMPORAL_RESOLVE_ALPHA_WGSL_3D : TEMPORAL_RESOLVE_WGSL_3D;
    this.sharpenWgsl = alpha ? TEMPORAL_SHARPEN_ALPHA_WGSL_3D : TEMPORAL_SHARPEN_WGSL_3D;
    this.formats = alpha ? [HISTORY, MEMORY, ALPHA] : [HISTORY, MEMORY];
    this.#targets = this.formats.map(() => ({ view: undefined!, loadOp: 'clear', storeOp: 'store' }));
    this.#pass = { colorAttachments: this.#targets };
  }
  /** The one descriptor of the first pass, over these views. */
  into(color: GPUTextureView, memory: GPUTextureView, alpha: GPUTextureView | undefined): GPURenderPassDescriptor {
    this.#targets[0]!.view = color;
    this.#targets[1]!.view = memory;
    if (alpha) this.#targets[2]!.view = alpha;
    // The recorder may have asked this descriptor for timestamps in an earlier frame.
    delete this.#pass.timestampWrites;
    return this.#pass;
  }
  layouts(device: GPUDevice): { resolve: GPUBindGroupLayout; sharpen: GPUBindGroupLayout } {
    if (this.#layouts?.device !== device)
      this.#layouts = {
        device,
        resolve: device.createBindGroupLayout({
          entries: [
            { binding: 0, visibility: FRAGMENT, buffer: {} },
            texture(1),
            texture(2, 'depth'),
            texture(3, 'unfilterable-float'),
            texture(4),
            texture(5, 'uint'),
            { binding: 6, visibility: FRAGMENT, sampler: {} },
            { binding: 7, visibility: FRAGMENT, sampler: { type: 'non-filtering' } },
            ...(this.alpha ? [texture(8)] : [])
          ]
        }),
        sharpen: device.createBindGroupLayout({
          entries: [
            { binding: 0, visibility: FRAGMENT, buffer: {} },
            texture(1, 'unfilterable-float'),
            ...(this.alpha ? [texture(2, 'unfilterable-float')] : [])
          ]
        })
      };
    return this.#layouts;
  }
  forgetDevice(): void {
    this.#layouts = undefined;
  }
}

const sameMatrix = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false;
  return true;
};
/** What one view carries from frame to frame, beside the two textures of its history. */
class ViewState {
  phase = 0;
  settings: TemporalAA3D | undefined;
  resets = 0;
  parallel = false;
  recorded = false;
  readonly shift = new Float32Array(2);
  // Of the frame at hand and of the last one recorded, without the shift.
  readonly now = new Float64Array(16);
  readonly before = new Float64Array(16);
}

/**
 * The effect of `postProcess.temporal`. Before the scene is drawn it moves the samples within their pixels; after it,
 * the frame joins the view's history and the sharpened history becomes the picture.
 */
class TemporalEffect3D implements PostEffect3D {
  readonly key = 'temporal';
  readonly stage = 'temporal';
  readonly order = 0;
  // The class of its settings, which names this file: importing it back would go round in a circle.
  readonly #settings: typeof TemporalAA3D;
  #views = new WeakMap<object, ViewState>();
  readonly #params = new Float32Array(TEMPORAL_PARAMS_FLOATS_3D);
  readonly #inverse = new Float64Array(16);
  readonly #reproject = new Float64Array(16);
  readonly #opaque = new TemporalKind(false);
  readonly #seeThrough = new TemporalKind(true);

  constructor(settings: typeof TemporalAA3D) {
    this.#settings = settings;
  }
  active({ temporal }: PostProcessSettings3D): boolean {
    if (temporal !== undefined && !(temporal instanceof this.#settings))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'postProcess.temporal must come from createTemporalAA3D');
    return temporal !== undefined && temporal.enabled;
  }
  needs(): number {
    return POST_NEEDS_3D.depth | POST_NEEDS_3D.velocity;
  }
  prepare(frame: PostFrame3D): void {
    const { camera, innerWidth: width, innerHeight: height, jitter } = frame;
    let view = this.#views.get(frame.view);
    if (!view) this.#views.set(frame.view, (view = new ViewState()));
    // The last row tells a parallel projection. Between the two kinds, as after `reset`, a new picture starts.
    const settings = frame.settings.temporal!,
      parallel = camera.projectionMatrix[11] === 0;
    // Reset counts belong to one settings object. Replacing it starts a new history for each view.
    if (view.settings !== settings || view.resets !== settings.resets || view.parallel !== parallel)
      view.recorded = false;
    view.settings = settings;
    view.resets = settings.resets;
    view.parallel = parallel;
    // Over another view's picture the samples lie where that one's do, and what did not say how it moved, as the sky,
    // is that one's too.
    const under = frame.under && this.#views.get(frame.under);
    view.now.set(under ? under.now : camera.viewProjectionMatrix);
    view.phase = under ? under.phase : view.phase + 1;
    temporalJitter3D(view.shift, view.phase, temporalPhases3D(width, frame.outputWidth));
    jitter[0] = (2 * view.shift[0]!) / width;
    jitter[1] = (-2 * view.shift[1]!) / height;
  }
  /** Fill the uniform block; `known` when the last frame of the view is there to build on. */
  #fill(view: ViewState, context: PostContext3D, known: boolean): void {
    const p = this.#params,
      { innerWidth: width, innerHeight: height, outputWidth, outputHeight } = context,
      projection = context.camera.projectionMatrix;
    if (known && !sameMatrix(view.before, view.now)) {
      if (mat4Invert(this.#inverse, view.now)) mat4Multiply(this.#reproject, view.before, this.#inverse);
      else known = false;
      for (let i = 0; i < 16; i++) p[i] = this.#reproject[i]!;
    } else for (let i = 0; i < 16; i++) p[i] = i % 5 === 0 ? 1 : 0;
    // Clip depth is 2 * depth - 1. In perspective it is -A + B / distance; in parallel it falls evenly with distance.
    const a = projection[10]!,
      b = projection[14]!;
    p[16] = view.parallel ? -1 : 2 / b;
    p[17] = view.parallel ? 1.000001 : (a - 1) / b;
    p[18] = view.parallel ? 1 : 0;
    p[19] = 0;
    p[20] = width;
    p[21] = height;
    p[22] = 1 / width;
    p[23] = 1 / height;
    p[24] = outputWidth;
    p[25] = outputHeight;
    p[26] = 1 / outputWidth;
    p[27] = 1 / outputHeight;
    p[28] = view.shift[0]!;
    p[29] = view.shift[1]!;
    p[30] = known ? 1 : 0;
    p[31] = view.phase % 1024;
    // The weight a frame adds to a pixel on average: the area under the kernel, over the output pixels a sample serves.
    const falloff = 3.2,
      ratio = outputWidth / width,
      each = Math.PI / falloff / (ratio * ratio);
    p[32] = 20;
    p[33] = 3;
    p[34] = 8;
    p[35] = context.settings.temporal!.sharpness;
    p[36] = falloff;
    p[37] = 1.6;
    p[38] = each;
    p[39] = each * 3;
    p[40] = 0.9;
    p[41] = 2;
    p[42] = -0.75;
    p[43] = 1.08;
  }
  warm({ device, format, seeThrough, pipeline }: PostWarmup3D): void {
    const kind = seeThrough ? this.#seeThrough : this.#opaque,
      { resolve, sharpen } = kind.layouts(device);
    pipeline('resolve' + kind.suffix, kind.resolveWgsl, resolve, kind.formats);
    pipeline('sharpen' + kind.suffix, kind.sharpenWgsl, sharpen, format);
  }
  record(context: PostContext3D): void {
    const view = this.#views.get(context.view);
    if (!view) return;
    const { outputWidth: width, outputHeight: height } = context,
      kind = context.seeThrough ? this.#seeThrough : this.#opaque,
      { resolve, sharpen } = kind.layouts(context.device),
      color = context.history('color', width, height, HISTORY),
      memory = context.history('memory', width, height, MEMORY),
      alpha = kind.alpha ? context.history('alpha', width, height, ALPHA) : undefined;
    this.#fill(view, context, view.recorded && color.valid && memory.valid && alpha?.valid !== false);
    const params = context.uniform('params', this.#params),
      gathers: PostResource3D[] = [
        params,
        context.color,
        context.depth,
        context.velocity,
        color.read,
        memory.read,
        context.linear,
        context.nearest
      ],
      sharpens: PostResource3D[] = [params, color.write];
    if (alpha) {
      gathers.push(alpha.read);
      sharpens.push(alpha.write);
    }
    const into = kind.into(color.write, memory.write, alpha?.write),
      pass = context.beginPass('temporal/resolve', into, width, height);
    pass.setPipeline(context.pipeline('resolve' + kind.suffix, kind.resolveWgsl, resolve, kind.formats));
    pass.setBindGroup(0, context.group('resolve' + kind.suffix, resolve, gathers));
    pass.draw(3);
    context.endPass(pass);
    context.fullscreen(
      'temporal/sharpen',
      context.pipeline('sharpen' + kind.suffix, kind.sharpenWgsl, sharpen, context.format),
      context.group('sharpen' + kind.suffix, sharpen, sharpens),
      context.write(),
      width,
      height
    );
    view.before.set(view.now);
    view.recorded = true;
  }
  forgetView(view: object): void {
    this.#views.delete(view);
  }
  forgetDevice(): void {
    this.#opaque.forgetDevice();
    this.#seeThrough.forgetDevice();
  }
  dispose(): void {
    this.forgetDevice();
    this.#views = new WeakMap();
  }
}
export const createTemporalEffect3D = (settings: typeof TemporalAA3D): PostEffect3D => new TemporalEffect3D(settings);
