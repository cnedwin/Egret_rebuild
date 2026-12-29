// SPDX-License-Identifier: Apache-2.0
// Automatic exposure: the picture brightens in a dark room and settles when the door opens. The scene's light is
// averaged on the GPU in logarithms, as E. Reinhard et al., "Photographic Tone Reproduction for Digital Images"
// (2002), sets the key of a picture, down to one pixel; a second single pixel follows it over time. Nothing is read
// back, so a frame never waits.
import { World3DError, requireFinite3D } from '../../rendering/world3d/core3D.js';
import {
  FX_FRAME_3D,
  FX_VERTEX_WGSL_3D,
  FxPass3D,
  fxSurface3D,
  type FxFrame3D,
  type FxSurface3D
} from './fullscreenFx3D.js';

/** Automatic exposure to make. */
export interface AutoExposureOptions3D {
  /** The least the picture is multiplied by, in bright light. Default 0.25. */
  readonly min?: number;
  /** The most it is multiplied by, in the dark. Default 4. */
  readonly max?: number;
  /** Stops added to what is measured: 1 is twice as bright, -1 half. Default 0. */
  readonly compensation?: number;
  /** Seconds until most of the change is made when the scene gets brighter; 0 is at once. Default 0.35. */
  readonly brightTime?: number;
  /** The same when it gets darker. Default 1.2. */
  readonly darkTime?: number;
  /** How much more the middle of the picture counts than its corners, 0 to 1. Default 0.5. */
  readonly centerWeight?: number;
  /** Multiply by this and measure nothing, so that a picture always comes out the same. */
  readonly fixed?: number;
}

function positive(value: number, field: string): number {
  if (requireFinite3D(value, field) <= 0) throw new World3DError('WORLD3D_INPUT_INVALID', field + ' is more than 0');
  return value;
}
function seconds(value: number, field: string): number {
  if (requireFinite3D(value, field) < 0) throw new World3DError('WORLD3D_INPUT_INVALID', field + ' is 0 or more');
  return value;
}

/** Settings of automatic exposure, for `renderer.postProcess.autoExposure`. They may change at any time. */
export class AutoExposure3D {
  enabled = true;
  #min = 0.25;
  #max = 4;
  #compensation = 0;
  #brightTime = 0.35;
  #darkTime = 1.2;
  #centerWeight = 0.5;
  #fixed: number | undefined;
  #cuts = 0;
  constructor(options: AutoExposureOptions3D = {}) {
    this.setRange(options.min ?? 0.25, options.max ?? 4);
    if (options.compensation !== undefined) this.compensation = options.compensation;
    if (options.brightTime !== undefined) this.brightTime = options.brightTime;
    if (options.darkTime !== undefined) this.darkTime = options.darkTime;
    if (options.centerWeight !== undefined) this.centerWeight = options.centerWeight;
    if (options.fixed !== undefined) this.fixed = options.fixed;
  }
  get min(): number {
    return this.#min;
  }
  get max(): number {
    return this.#max;
  }
  /** The least and the most the picture is multiplied by. */
  setRange(min: number, max: number): void {
    positive(min, 'autoExposure.min');
    if (positive(max, 'autoExposure.max') < min)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'autoExposure.max is not less than min');
    this.#min = min;
    this.#max = max;
  }
  get compensation(): number {
    return this.#compensation;
  }
  set compensation(value: number) {
    this.#compensation = requireFinite3D(value, 'autoExposure.compensation');
  }
  get brightTime(): number {
    return this.#brightTime;
  }
  set brightTime(value: number) {
    this.#brightTime = seconds(value, 'autoExposure.brightTime');
  }
  get darkTime(): number {
    return this.#darkTime;
  }
  set darkTime(value: number) {
    this.#darkTime = seconds(value, 'autoExposure.darkTime');
  }
  get centerWeight(): number {
    return this.#centerWeight;
  }
  set centerWeight(value: number) {
    if (requireFinite3D(value, 'autoExposure.centerWeight') < 0 || value > 1)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'autoExposure.centerWeight is between 0 and 1');
    this.#centerWeight = value;
  }
  /** While set, the picture is multiplied by this and nothing is measured. */
  get fixed(): number | undefined {
    return this.#fixed;
  }
  set fixed(value: number | undefined) {
    this.#fixed = value === undefined ? undefined : positive(value, 'autoExposure.fixed');
  }
  /** Take the next frame's exposure at once, without adapting: after a cut, a teleport or a loaded save. */
  cut(): void {
    this.#cuts++;
  }
  /** How many times `cut` was called. */
  get cuts(): number {
    return this.#cuts;
  }
}
/** Makes the settings of automatic exposure. */
export function createAutoExposure3D(options: AutoExposureOptions3D = {}): AutoExposure3D {
  return new AutoExposure3D(options);
}

/** Sixteen taps between four pixels each: all of the eight by eight that one pixel of the output covers. */
const FOOT = /* wgsl */ `
fn foot(uv: vec2f, pixel: vec2f, i: i32) -> vec2f { return uv + (vec2f(f32(i & 3), f32(i >> 2)) - 1.5) * 0.25 * pixel; }
`;
/** An eighth of the size: r, the logarithm of the light times its weight; g, the weight. */
export const EXPOSURE_METER_WGSL_3D =
  FX_VERTEX_WGSL_3D +
  FOOT +
  /* wgsl */ `
struct Params { a: vec4f, b: vec4f }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let pixel = vec2f(dpdx(input.uv.x), dpdy(input.uv.y));
    // A glint must not weigh as much as a wall, so no more than four pixels are mixed before the logarithm.
    var light = 0.0;
    for (var i = 0; i < 16; i++) {
        let c = textureSampleLevel(source, linearSampler, foot(input.uv, pixel, i), 0.0).rgb;
        light += log2(clamp(dot(c, vec3f(0.2126, 0.7152, 0.0722)), 0.0001, 10000.0));
    }
    let aside = input.uv * 2.0 - 1.0;
    let weight = mix(1.0, exp(-2.0 * dot(aside, aside)), params.b.z);
    return vec4f(light / 16.0 * weight, weight, 0.0, 1.0);
}`;
/** An eighth of the size again, until one pixel is left. */
export const EXPOSURE_REDUCE_WGSL_3D =
  FX_VERTEX_WGSL_3D +
  FOOT +
  /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let pixel = vec2f(dpdx(input.uv.x), dpdy(input.uv.y));
    var sum = vec4f(0.0);
    for (var i = 0; i < 16; i++) { sum += textureSampleLevel(source, linearSampler, foot(input.uv, pixel, i), 0.0); }
    return sum / 16.0;
}`;
/** One pixel. r: what the picture is multiplied by; g: its logarithm, which the next frame goes on from. */
export const EXPOSURE_ADAPT_WGSL_3D =
  FX_VERTEX_WGSL_3D +
  /* wgsl */ `
struct Params {
    a: vec4f, // lowest and highest stop, the stop of middle gray, the fixed stop
    b: vec4f, // how much of the change is made when it gets brighter, and darker; center weight; 0 follow, 1 at once, 2 fixed
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var measured: texture_2d<f32>;
@group(0) @binding(2) var before: texture_2d<f32>;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    var stop = params.a.w;
    if (params.b.w < 1.5) {
        let m = textureLoad(measured, vec2i(0), 0);
        let aim = clamp(params.a.z - m.r / max(m.g, 1e-6), params.a.x, params.a.y);
        let last = textureLoad(before, vec2i(0), 0).g;
        stop = select(last + (aim - last) * select(params.b.y, params.b.x, aim < last), aim, params.b.w > 0.5);
    }
    return vec4f(exp2(stop), stop, 0.0, 1.0);
}`;
/** For a shader that ends the picture: declares the pixel at `binding`, and `exposure()` reads it. */
export function exposureWgsl3D(binding: number): string {
  return /* wgsl */ `
@group(0) @binding(${binding}) var exposureTexture: texture_2d<f32>;
fn exposure() -> f32 { return textureLoad(exposureTexture, vec2i(0), 0).r; }
`;
}

/** The logarithm of middle gray, 0.18. */
const MIDDLE = Math.log2(0.18);
/** The share of a change made in `dt` seconds by one that makes 63 percent of it in `time`. */
export function exposureShare3D(dt: number, time: number): number {
  if (!(dt > 0)) return 0;
  return time > 0 ? 1 - Math.exp(-dt / time) : 1;
}
export function writeExposureParams3D(out: Float32Array, settings: AutoExposure3D, dt: number, atOnce: boolean): void {
  out[0] = Math.log2(settings.min);
  out[1] = Math.log2(settings.max);
  out[2] = MIDDLE + settings.compensation;
  out[3] = Math.log2(settings.fixed ?? 1);
  out[4] = exposureShare3D(dt, settings.brightTime);
  out[5] = exposureShare3D(dt, settings.darkTime);
  out[6] = settings.centerWeight;
  out[7] = settings.fixed !== undefined ? 2 : atOnce ? 1 : 0;
}

const UNIFORM_COPY_DST = 0x48;
/** The edge of the square of pixels that one pixel of the next image stands for. */
const STEP = 8;
/** The passes of automatic exposure on one device, for one view. */
export class ExposurePasses3D {
  readonly #meter = new FxPass3D('exposure-meter', EXPOSURE_METER_WGSL_3D, 'rg16float');
  readonly #reduce: FxPass3D[] = [];
  readonly #adapt = new FxPass3D('exposure-adapt', EXPOSURE_ADAPT_WGSL_3D, 'rg32float');
  readonly #levels: (FxSurface3D | undefined)[] = [];
  readonly #history: (FxSurface3D | undefined)[] = [undefined, undefined];
  readonly #params = new Float32Array(8);
  readonly #list: GPUBindingResource[] = [];
  #uniform: { buffer: GPUBuffer } | undefined;
  #sampler: GPUSampler | undefined;
  #current = 0;
  #settled = false;
  #cuts = -1;

  /** Measures `context.color` and gives the view of the pixel that holds this frame's exposure. */
  record(context: FxFrame3D, settings: AutoExposure3D): GPUTextureView {
    const { device, memory } = context,
      list = this.#list;
    const uniform = (this.#uniform ??= {
      buffer: memory.buffer(device, 'post', { size: this.#params.byteLength, usage: UNIFORM_COPY_DST })
    });
    const sampler = (this.#sampler ??= device.createSampler({ magFilter: 'linear', minFilter: 'linear' }));
    const atOnce = !this.#settled || this.#cuts !== settings.cuts;
    writeExposureParams3D(this.#params, settings, context.frame[FX_FRAME_3D.deltaSeconds]!, atOnce);
    device.queue.writeBuffer(uniform.buffer, 0, this.#params);
    this.#settled = true;
    this.#cuts = settings.cuts;
    let measured = this.#levels[0];
    if (settings.fixed === undefined || !measured) {
      let width = Math.ceil(context.width / STEP),
        height = Math.ceil(context.height / STEP);
      measured = this.#levels[0] = fxSurface3D(context, measured, width, height, 'rg16float');
      if (settings.fixed === undefined) {
        list.length = 3;
        list[0] = uniform;
        list[1] = context.color;
        list[2] = sampler;
        this.#meter.draw(context, measured.view, width, height, list);
        list.length = 2;
        list[1] = sampler;
        for (let i = 1; width > 1 || height > 1; i++) {
          width = Math.ceil(width / STEP);
          height = Math.ceil(height / STEP);
          list[0] = measured.view;
          measured = this.#levels[i] = fxSurface3D(context, this.#levels[i], width, height, 'rg16float');
          const pass = (this.#reduce[i] ??= new FxPass3D('exposure-meter', EXPOSURE_REDUCE_WGSL_3D, 'rg16float'));
          pass.draw(context, measured.view, width, height, list);
        }
      }
    }
    const last = (this.#history[this.#current] = fxSurface3D(context, this.#history[this.#current], 1, 1, 'rg32float'));
    this.#current ^= 1;
    const next = (this.#history[this.#current] = fxSurface3D(context, this.#history[this.#current], 1, 1, 'rg32float'));
    list.length = 3;
    list[0] = uniform;
    list[1] = measured.view;
    list[2] = last.view;
    this.#adapt.draw(context, next.view, 1, 1, list);
    return next.view;
  }
  /** After the device was lost: what was made on it is gone, and the next frame adapts at once. */
  forgetDevice(): void {
    this.#meter.forget();
    this.#adapt.forget();
    for (const pass of this.#reduce) pass?.forget();
    this.#uniform = this.#sampler = undefined;
    this.#levels.length = 0;
    this.#history[0] = this.#history[1] = undefined;
    this.#settled = false;
  }
  dispose(memory: FxFrame3D['memory']): void {
    memory.destroy(this.#uniform?.buffer);
    for (const surface of [...this.#levels, ...this.#history]) memory.destroy(surface?.texture);
    this.forgetDevice();
  }
}
