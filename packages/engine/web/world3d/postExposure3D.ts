// SPDX-License-Identifier: Apache-2.0
// Automatic exposure: the picture brightens in a dark room and settles when the door opens. The scene's light is
// averaged on the GPU in logarithms, as E. Reinhard et al., "Photographic Tone Reproduction for Digital Images"
// (2002), sets the key of a picture, down to one pixel; a second single pixel follows it over time. Nothing is read
// back, so a frame never waits.
import { World3DError, requireFinite3D } from '../../rendering/world3d/core3D.js';
import { FX_FRAME_3D, FxPass3D } from './fullscreenFx3D.js';
import type { PostEffect3D, PostResource3D } from './postEffects3D.js';
import { POST_NEEDS_3D } from './postPass3D.js';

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
export const EXPOSURE_ADAPT_WGSL_3D = /* wgsl */ `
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

/** The edge of the square of pixels that one pixel of the next image stands for. */
const STEP = 8;
/** The settings a frame has, or undefined without automatic exposure. */
function asked(value: AutoExposure3D | undefined): AutoExposure3D | undefined {
  if (value === undefined || value === null) return undefined;
  if (!(value instanceof AutoExposure3D))
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'postProcess.autoExposure must come from createAutoExposure3D, or be undefined'
    );
  return value.enabled ? value : undefined;
}
/** Automatic exposure as a part of the pass that ends the chain. Every view adapts by itself. */
export function makeAutoExposure3D(): PostEffect3D {
  const meter = new FxPass3D(
      'meter',
      'exposure-meter',
      EXPOSURE_METER_WGSL_3D,
      ['uniform', 'texture', 'sampler'],
      'rg16float'
    ),
    reduce = new FxPass3D('reduce', 'exposure-meter', EXPOSURE_REDUCE_WGSL_3D, ['texture', 'sampler'], 'rg16float'),
    adapt = new FxPass3D('adapt', 'exposure-adapt', EXPOSURE_ADAPT_WGSL_3D, ['uniform', 'load', 'load'], 'rg32float');
  const passes = [meter, reduce, adapt],
    // Eight times smaller each time: six levels reach one pixel from any size a texture has.
    levels = Array.from({ length: 6 }, (_, i) => 'level' + i),
    params = new Float32Array(8),
    list: PostResource3D[] = [],
    composed: PostResource3D[] = [];
  let cuts = new WeakMap<object, number>();
  return {
    key: 'autoExposure',
    stage: 'composite',
    order: 0,
    active: settings => asked(settings.autoExposure) !== undefined,
    // The older hook may be the fog that fills the picture: it is to be in the light that is measured.
    needs: settings => (settings.custom ? POST_NEEDS_3D.settled : 0),
    composite: {
      key: 'auto',
      place: 'exposure',
      bindings: [{ texture: { sampleType: 'unfilterable-float' } }],
      wgsl: exposureWgsl3D
    },
    warm(maker) {
      for (const pass of passes) pass.warm(maker);
    },
    record(c) {
      const settings = asked(c.settings.autoExposure);
      if (!settings) return;
      const history = c.history('exposure', 1, 1, 'rg32float');
      writeExposureParams3D(
        params,
        settings,
        c.frame[FX_FRAME_3D.deltaSeconds]!,
        !history.valid || cuts.get(c.view) !== settings.cuts
      );
      cuts.set(c.view, settings.cuts);
      const uniform = c.uniform('params', params);
      // A fixed exposure reads nothing it is given here.
      let measured = history.read;
      if (settings.fixed === undefined) {
        let { width, height } = c;
        for (let i = 0; i === 0 || width > 1 || height > 1; i++) {
          width = Math.ceil(width / STEP);
          height = Math.ceil(height / STEP);
          const level = c.scratch(levels[i]!, width, height, 'rg16float');
          if (i === 0) {
            list.length = 3;
            list[0] = uniform;
            list[1] = c.color;
            list[2] = c.linear;
            meter.draw(c, level, width, height, list);
          } else {
            list.length = 2;
            list[0] = measured;
            list[1] = c.linear;
            reduce.draw(c, level, width, height, list, levels[i]);
          }
          measured = level;
        }
      }
      list.length = 3;
      list[0] = uniform;
      list[1] = measured;
      list[2] = history.read;
      adapt.draw(c, history.write, 1, 1, list);
      composed[0] = history.write;
      c.compose(composed);
      list.length = 0;
    },
    forgetView: view => void cuts.delete(view),
    forgetDevice() {
      for (const pass of passes) pass.forget();
      composed.length = 0;
      cuts = new WeakMap();
    },
    dispose() {}
  };
}
