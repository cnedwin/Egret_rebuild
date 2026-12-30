// SPDX-License-Identifier: Apache-2.0
// Automatic exposure: the picture brightens in a dark room and settles when the door opens. The scene's light is
// averaged on the GPU in logarithms, as E. Reinhard et al., "Photographic Tone Reproduction for Digital Images"
// (2002), sets the key of a picture, down to one pixel; a second single pixel follows it over time. Nothing is read
// back, so a frame never waits.
import { World3DError, requireFinite3D } from '../../rendering/world3d/core3D.js';
import { FX_FRAME_3D, FxPass3D, SeenCuts3D } from './fullscreenFx3D.js';
import type { Program3D } from './gpuResources3D.js';
import { offerPostEffect3D } from './postEffects3D.js';
import type { PostEffect3D, PostResource3D } from './postEffects3D.js';
import type { PostViewState3D } from './postFrame3D.js';
import type { PostPartContextWebGL23D, PostPartWebGL23D } from './postPartWebGL23D.js';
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
    offerPostEffect3D('autoExposure', makeAutoExposure3D);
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
export const EXPOSURE_METER_WGSL_3D = /* @__PURE__ */ (() =>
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
}`)();
/** An eighth of the size again, until one pixel is left. */
export const EXPOSURE_REDUCE_WGSL_3D = /* @__PURE__ */ (() =>
  FOOT +
  /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let pixel = vec2f(dpdx(input.uv.x), dpdy(input.uv.y));
    var sum = vec4f(0.0);
    for (var i = 0; i < 16; i++) { sum += textureSampleLevel(source, linearSampler, foot(input.uv, pixel, i), 0.0); }
    return sum / 16.0;
}`)();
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

// The same three programs and the same function for WebGL2.
const HEAD_GLSL = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec4 uParams[2];
uniform highp sampler2D uSource;
`;
const FOOT_GLSL = /* @__PURE__ */ (() =>
  HEAD_GLSL +
  /* glsl */ `vec2 foot(vec2 pixel, int i) { return vUv + (vec2(float(i & 3), float(i >> 2)) - 1.5) * 0.25 * pixel; }
`)();
export const EXPOSURE_METER_GLSL_3D = /* @__PURE__ */ (() =>
  FOOT_GLSL +
  /* glsl */ `
void main() {
    vec2 pixel = vec2(dFdx(vUv.x), dFdy(vUv.y));
    float light = 0.0;
    for (int i = 0; i < 16; i++) {
        vec3 c = textureLod(uSource, foot(pixel, i), 0.0).rgb;
        light += log2(clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0001, 10000.0));
    }
    vec2 aside = vUv * 2.0 - 1.0;
    float weight = mix(1.0, exp(-2.0 * dot(aside, aside)), uParams[1].z);
    outColor = vec4(light / 16.0 * weight, weight, 0.0, 1.0);
}`)();
export const EXPOSURE_REDUCE_GLSL_3D = /* @__PURE__ */ (() =>
  FOOT_GLSL +
  /* glsl */ `
void main() {
    vec2 pixel = vec2(dFdx(vUv.x), dFdy(vUv.y));
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 16; i++) sum += textureLod(uSource, foot(pixel, i), 0.0);
    outColor = sum / 16.0;
}`)();
export const EXPOSURE_ADAPT_GLSL_3D = /* @__PURE__ */ (() =>
  HEAD_GLSL +
  /* glsl */ `
uniform highp sampler2D uBefore;
void main() {
    float stop = uParams[0].w;
    if (uParams[1].w < 1.5) {
        vec4 m = texelFetch(uSource, ivec2(0), 0);
        float aim = clamp(uParams[0].z - m.r / max(m.g, 1e-6), uParams[0].x, uParams[0].y);
        float last = texelFetch(uBefore, ivec2(0), 0).g;
        stop = uParams[1].w > 0.5 ? aim : last + (aim - last) * (aim < last ? uParams[1].x : uParams[1].y);
    }
    outColor = vec4(exp2(stop), stop, 0.0, 1.0);
}`)();
export const EXPOSURE_GLSL_3D = /* glsl */ `
uniform highp sampler2D uExposure;
float exposure() { return texelFetch(uExposure, ivec2(0), 0).r; }
`;

/** The logarithm of middle gray, 0.18. */
const MIDDLE = Math.log2(0.18);
/** The share of a change made in `dt` seconds by one that makes 63 percent of it in `time`. */
export function exposureShare3D(dt: number, time: number): number {
  if (!(dt > 0)) return 0;
  return time > 0 ? 1 - Math.exp(-dt / time) : 1;
}
/** More stops than a picture has either way; its light times two to this many is still a number. */
const MOST_STOPS = 32;
const stops = (value: number): number => Math.min(Math.max(value, -MOST_STOPS), MOST_STOPS);
export function writeExposureParams3D(out: Float32Array, settings: AutoExposure3D, dt: number, atOnce: boolean): void {
  out[0] = stops(Math.log2(settings.min));
  out[1] = stops(Math.log2(settings.max));
  out[2] = stops(MIDDLE + settings.compensation);
  out[3] = stops(Math.log2(settings.fixed ?? 1));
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
interface Surface {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}
interface Adapted {
  readonly surfaces: readonly [Surface, Surface];
  turn: number;
  /** The view's own count of frames when it was last measured. */
  last: number;
}
/** More sizes than two views need by turns. */
const KEPT_LEVELS = 12;
/** What WebGL2 draws for it. */
class ExposureWebGL23D implements PostPartWebGL23D {
  readonly glsl = EXPOSURE_GLSL_3D;
  readonly floats = true;
  readonly #levels = new Map<number, Surface>();
  readonly #views = new Map<object, Adapted>();
  readonly #cuts = new SeenCuts3D();
  readonly #params = new Float32Array(8);
  #gl: WebGL2RenderingContext | undefined;
  #shown: WebGLTexture | null = null;

  private surface(gl: WebGL2RenderingContext, width: number, height: number, format: number, filter: number): Surface {
    const texture = gl.createTexture(),
      framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) throw new World3DError('WORLD3D_CONTEXT_LOST', 'exposure surface');
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer };
  }
  private free(surface: Surface): void {
    this.#gl!.deleteTexture(surface.texture);
    this.#gl!.deleteFramebuffer(surface.framebuffer);
  }
  private use(gl: WebGL2RenderingContext, { program, uniforms }: Program3D, source: WebGLTexture): void {
    gl.useProgram(program);
    if (uniforms['uParams']) gl.uniform4fv(uniforms['uParams'], this.#params);
    if (uniforms['uSource']) gl.uniform1i(uniforms['uSource'], 0);
    if (uniforms['uBefore']) gl.uniform1i(uniforms['uBefore'], 7);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
  }
  private measure(c: PostPartContextWebGL23D): WebGLTexture {
    const { gl } = c;
    let { width, height, color: source } = c;
    // The sizes of a view that was resized are of no more use.
    if (this.#levels.size > KEPT_LEVELS) {
      for (const level of this.#levels.values()) this.free(level);
      this.#levels.clear();
    }
    for (let i = 0; i === 0 || width > 1 || height > 1; i++) {
      width = Math.ceil(width / STEP);
      height = Math.ceil(height / STEP);
      const size = width * 65536 + height;
      let level = this.#levels.get(size);
      if (!level) this.#levels.set(size, (level = this.surface(gl, width, height, gl.RG16F, gl.LINEAR)));
      this.use(
        gl,
        i === 0
          ? c.program('exposure-meter', EXPOSURE_METER_GLSL_3D)
          : c.program('exposure-reduce', EXPOSURE_REDUCE_GLSL_3D),
        source
      );
      c.draw(level.framebuffer, width, height);
      source = level.texture;
    }
    return source;
  }
  record(c: PostPartContextWebGL23D): boolean {
    const { gl, view } = c,
      settings = asked(c.settings.autoExposure);
    if (!settings) return false;
    this.#gl = gl;
    let adapted = this.#views.get(view);
    if (!adapted) {
      const make = (): Surface => this.surface(gl, 1, 1, gl.RG32F, gl.NEAREST);
      this.#views.set(view, (adapted = { surfaces: [make(), make()], turn: 0, last: -1 }));
    }
    const cut = this.#cuts.take(view, settings);
    writeExposureParams3D(
      this.#params,
      settings,
      c.frame[FX_FRAME_3D.deltaSeconds]!,
      cut || adapted.last !== view.count - 1
    );
    adapted.last = view.count;
    const before = adapted.surfaces[adapted.turn]!.texture;
    adapted.turn = 1 - adapted.turn;
    const next = adapted.surfaces[adapted.turn]!,
      measured = settings.fixed === undefined ? this.measure(c) : before;
    this.use(gl, c.program('exposure-adapt', EXPOSURE_ADAPT_GLSL_3D), measured);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, before);
    c.draw(next.framebuffer, 1, 1);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.#shown = next.texture;
    return true;
  }
  bind(gl: WebGL2RenderingContext, { uniforms }: Program3D): void {
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, this.#shown);
    if (uniforms['uExposure']) gl.uniform1i(uniforms['uExposure'], 7);
  }
  forgetView(view: PostViewState3D): void {
    const adapted = this.#views.get(view);
    if (!adapted) return;
    for (const surface of adapted.surfaces) this.free(surface);
    this.#views.delete(view);
    this.#cuts.forget(view);
  }
  forget(): void {
    this.#levels.clear();
    this.#views.clear();
    this.#cuts.clear();
    this.#shown = null;
    this.#gl = undefined;
  }
  dispose(): void {
    if (this.#gl) {
      for (const level of this.#levels.values()) this.free(level);
      for (const { surfaces } of this.#views.values()) for (const surface of surfaces) this.free(surface);
    }
    this.forget();
  }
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
  const webgl2 = new ExposureWebGL23D();
  const cuts = new SeenCuts3D();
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
      wgsl: exposureWgsl3D,
      webgl2
    },
    warm(maker) {
      for (const pass of passes) pass.warm(maker);
    },
    record(c) {
      const settings = asked(c.settings.autoExposure);
      if (!settings) return;
      const history = c.history('exposure', 1, 1, 'rg32float'),
        cut = cuts.take(c.view, settings);
      writeExposureParams3D(params, settings, c.frame[FX_FRAME_3D.deltaSeconds]!, cut || !history.valid);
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
    forgetView(view) {
      cuts.forget(view);
      webgl2.forgetView(view as PostViewState3D);
    },
    forgetDevice() {
      webgl2.forget();
      for (const pass of passes) pass.forget();
      composed.length = 0;
      cuts.clear();
    },
    dispose: () => webgl2.dispose()
  };
}
