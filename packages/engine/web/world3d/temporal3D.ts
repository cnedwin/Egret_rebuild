// SPDX-License-Identifier: Apache-2.0
// Temporal anti-aliasing and upscaling for WebGPU: the shift of the camera from frame to frame, and the effect that
// gathers the frames into one steady picture of the output's size.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { mat4Invert, mat4Multiply } from '../../rendering/world3d/math3D.js';
import type { PostContext3D, PostEffect3D, PostFrame3D, PostWarmup3D } from './postEffects3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import { POST_NEEDS_3D } from './postPass3D.js';
import { TEMPORAL_PARAMS_FLOATS_3D, TEMPORAL_RESOLVE_WGSL_3D, TEMPORAL_SHARPEN_WGSL_3D } from './temporalShaders3D.js';

/** What `createTemporalAA3D` takes. */
export interface TemporalAAOptions3D {
  /** How much the finished picture is sharpened, from 0 to 1. Default 0.5. */
  readonly sharpness?: number;
}
/**
 * Temporal anti-aliasing, and upscaling when the scene is drawn smaller than the output. Assign one to
 * `renderer.postProcess.temporal`. Call `reset()` when the view jumps, as at a cut between cameras.
 */
export class TemporalAA3D {
  /** Set false to stop it without giving up the object. */
  enabled = true;
  #sharpness = 0.5;
  #resets = 0;

  constructor(options: TemporalAAOptions3D = {}) {
    if (options.sharpness !== undefined) this.sharpness = options.sharpness;
  }
  /** How much the finished picture is sharpened, from 0 to 1. */
  get sharpness(): number {
    return this.#sharpness;
  }
  set sharpness(value: number) {
    if (!(value >= 0 && value <= 1))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'temporal sharpness is a number from 0 to 1');
    this.#sharpness = value;
  }
  /** How often `reset()` was called; every view compares it with the count it saw last. */
  get resets(): number {
    return this.#resets;
  }
  /** Forget the frames gathered so far, in every view: the next frame starts a new picture. */
  reset(): void {
    this.#resets++;
  }
}
/** Temporal anti-aliasing for `renderer.postProcess.temporal`. */
export function createTemporalAA3D(options?: TemporalAAOptions3D): TemporalAA3D {
  return new TemporalAA3D(options);
}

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
  TARGETS = [HISTORY, MEMORY] as const;

const sameMatrix = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false;
  return true;
};
/** What one view carries from frame to frame, beside the two textures of its history. */
class ViewState {
  phase = 0;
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
  #views = new WeakMap<object, ViewState>();
  readonly #params = new Float32Array(TEMPORAL_PARAMS_FLOATS_3D);
  readonly #inverse = new Float64Array(16);
  readonly #reproject = new Float64Array(16);
  #layouts: { device: GPUDevice; resolve: GPUBindGroupLayout; sharpen: GPUBindGroupLayout } | undefined;
  readonly #resolveTargets = [
    { view: undefined as unknown as GPUTextureView, loadOp: 'clear' as const, storeOp: 'store' as const },
    { view: undefined as unknown as GPUTextureView, loadOp: 'clear' as const, storeOp: 'store' as const }
  ];
  readonly #resolvePass: GPURenderPassDescriptor = { colorAttachments: this.#resolveTargets };

  active({ temporal }: PostProcessSettings3D): boolean {
    if (temporal !== undefined && !(temporal instanceof TemporalAA3D))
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
    const { resets } = frame.settings.temporal!,
      parallel = camera.projectionMatrix[11] === 0;
    if (view.resets !== resets || view.parallel !== parallel) view.recorded = false;
    view.resets = resets;
    view.parallel = parallel;
    view.now.set(camera.viewProjectionMatrix);
    view.phase++;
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
  #layoutsOf(device: GPUDevice): { resolve: GPUBindGroupLayout; sharpen: GPUBindGroupLayout } {
    if (this.#layouts?.device !== device)
      this.#layouts = {
        device,
        resolve: device.createBindGroupLayout({
          entries: [
            { binding: 0, visibility: FRAGMENT, buffer: {} },
            { binding: 1, visibility: FRAGMENT, texture: {} },
            { binding: 2, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
            { binding: 3, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
            { binding: 4, visibility: FRAGMENT, texture: {} },
            { binding: 5, visibility: FRAGMENT, texture: { sampleType: 'uint' } },
            { binding: 6, visibility: FRAGMENT, sampler: {} },
            { binding: 7, visibility: FRAGMENT, sampler: { type: 'non-filtering' } }
          ]
        }),
        sharpen: device.createBindGroupLayout({
          entries: [
            { binding: 0, visibility: FRAGMENT, buffer: {} },
            { binding: 1, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } }
          ]
        })
      };
    return this.#layouts!;
  }
  warm({ device, format, pipeline }: PostWarmup3D): void {
    const { resolve, sharpen } = this.#layoutsOf(device);
    pipeline('resolve', TEMPORAL_RESOLVE_WGSL_3D, resolve, TARGETS);
    pipeline('sharpen', TEMPORAL_SHARPEN_WGSL_3D, sharpen, format);
  }
  record(context: PostContext3D): void {
    const view = this.#views.get(context.view);
    if (!view) return;
    const { outputWidth: width, outputHeight: height } = context,
      { resolve, sharpen } = this.#layoutsOf(context.device),
      color = context.history('color', width, height, HISTORY),
      memory = context.history('memory', width, height, MEMORY);
    this.#fill(view, context, view.recorded && color.valid && memory.valid);
    const params = context.uniform('params', this.#params);
    this.#resolveTargets[0]!.view = color.write;
    this.#resolveTargets[1]!.view = memory.write;
    // The recorder may have asked this descriptor for timestamps in an earlier frame.
    delete this.#resolvePass.timestampWrites;
    const pass = context.beginPass('temporal/resolve', this.#resolvePass, width, height);
    pass.setPipeline(context.pipeline('resolve', TEMPORAL_RESOLVE_WGSL_3D, resolve, TARGETS));
    pass.setBindGroup(
      0,
      context.group('resolve', resolve, [
        params,
        context.color,
        context.depth,
        context.velocity,
        color.read,
        memory.read,
        context.linear,
        context.nearest
      ])
    );
    pass.draw(3);
    context.endPass(pass);
    context.fullscreen(
      'temporal/sharpen',
      context.pipeline('sharpen', TEMPORAL_SHARPEN_WGSL_3D, sharpen, context.format),
      context.group('sharpen', sharpen, [params, color.write]),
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
    this.#layouts = undefined;
  }
  dispose(): void {
    this.#layouts = undefined;
    this.#views = new WeakMap();
  }
}
export const createTemporalEffect3D = (): PostEffect3D => new TemporalEffect3D();
