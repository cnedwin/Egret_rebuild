// SPDX-License-Identifier: Apache-2.0
// Motion blur: what moves across the picture smears along its path, as an open shutter would see it. After
// M. McGuire et al., "A Reconstruction Filter for Plausible Motion Blur" (2012): the picture is cut into tiles, each
// tile takes the fastest movement in and around it, and every pixel gathers along that path the neighbours that
// would have crossed it.
import { World3DError, requireFinite3D } from '../../rendering/world3d/core3D.js';
import { mat4Multiply } from '../../rendering/world3d/math3D.js';
import { FX_FRAME_3D, FxPass3D, SeenCuts3D } from './fullscreenFx3D.js';
import type { FxBinding3D } from './fullscreenFx3D.js';
import { offerPostEffect3D } from './postEffects3D.js';
import type { PostEffect3D, PostResource3D } from './postEffects3D.js';
import { POST_NEEDS_3D } from './postPass3D.js';

/** Motion blur to make. */
export interface MotionBlurOptions3D {
  /** How much of the time between two frames the shutter is open, 0 to 1. Default 0.5, as film cameras have it. */
  readonly shutter?: number;
  /** The longest smear to either side, as a share of the picture's height, up to 0.05. Default 0.02. */
  readonly maxLength?: number;
}
/** Settings of motion blur, for `renderer.postProcess.motionBlur`. They may change at any time. */
export class MotionBlur3D {
  enabled = true;
  #shutter = 0.5;
  #maxLength = 0.02;
  #cuts = 0;
  constructor(options: MotionBlurOptions3D = {}) {
    offerPostEffect3D('motionBlur', makeMotionBlur3D);
    if (options.shutter !== undefined) this.shutter = options.shutter;
    if (options.maxLength !== undefined) this.maxLength = options.maxLength;
  }
  get shutter(): number {
    return this.#shutter;
  }
  set shutter(value: number) {
    if (requireFinite3D(value, 'motionBlur.shutter') < 0 || value > 1)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'motionBlur.shutter is between 0 and 1');
    this.#shutter = value;
  }
  get maxLength(): number {
    return this.#maxLength;
  }
  set maxLength(value: number) {
    if (requireFinite3D(value, 'motionBlur.maxLength') <= 0 || value > 0.05)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'motionBlur.maxLength is more than 0 and at most 0.05');
    this.#maxLength = value;
  }
  /** Leave the next frame of every view sharp: after a cut, a teleport or a loaded save, where nothing moved so far. */
  cut(): void {
    this.#cuts++;
  }
  /** How many times `cut` was called. */
  get cuts(): number {
    return this.#cuts;
  }
}
/** Makes the settings of motion blur. */
export function createMotionBlur3D(options: MotionBlurOptions3D = {}): MotionBlur3D {
  return new MotionBlur3D(options);
}

/** What the velocity image holds where nothing wrote it is this or more; there the camera alone moved the picture. */
export const VELOCITY_WRITTEN_BELOW_3D = 2;
export const MOTION_PARAMS_FLOATS_3D = 32;
const PARAMS = /* wgsl */ `
struct Params {
    before: mat4x4f, // from this frame's clip space to the last one's
    size: vec4f,     // width and height in pixels, half the shutter, the longest smear in pixels
    lens: vec4f,     // z: tile edge in pixels
    viewZ: vec4f,    // inverse projection rows for homogeneous view depth
    viewW: vec4f,
}
@group(0) @binding(0) var<uniform> params: Params;
`;
/** Full size. rg: half of the path each pixel takes while the shutter is open, in pixels; b: distance. */
export const MOTION_PATH_WGSL_3D = /* @__PURE__ */ (() =>
  PARAMS +
  /* wgsl */ `
@group(0) @binding(1) var velocityTexture: texture_2d<f32>;
@group(0) @binding(2) var depthTexture: texture_depth_2d;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    // The scene may have been drawn smaller than this picture, and one that wrote no velocities leaves a single texel.
    let depth = textureLoad(depthTexture, vec2i(input.uv * vec2f(textureDimensions(depthTexture))), 0);
    var moved = textureLoad(velocityTexture, vec2i(input.uv * vec2f(textureDimensions(velocityTexture))), 0).rg;
    let clip = vec4f(input.uv.x * 2.0 - 1.0, 1.0 - input.uv.y * 2.0, depth * 2.0 - 1.0, 1.0);
    if (abs(moved.x) >= ${VELOCITY_WRITTEN_BELOW_3D.toFixed(1)}) {
        // Still things and the sky: only the camera moved them.
        let was = params.before * clip;
        moved = select(vec2f(0.0), input.uv - vec2f(was.x / was.w * 0.5 + 0.5, 0.5 - was.y / was.w * 0.5), was.w > 0.0);
    }
    var path = moved * params.size.xy * params.size.z;
    let long = length(path);
    if (long > params.size.w) { path *= params.size.w / long; }
    let viewDepth = -dot(params.viewZ, clip) / max(dot(params.viewW, clip), 1e-8);
    return vec4f(path, clamp(viewDepth, 0.0001, 60000.0), 1.0);
}`)();
/** rg: the longest of the paths read, b: the length of the shortest. */
const longest = (params: string, edge: string, read: string, shortest: string) =>
  params +
  /* wgsl */ `
@group(0) @binding(${params ? 1 : 0}) var paths: texture_2d<f32>;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let edge = ${edge};
    let at = vec2i(input.position.xy);
    let last = vec2i(textureDimensions(paths)) - 1;
    var best = vec2f(0.0);
    var most = -1.0;
    var least = 1e9;
    for (var y = 0; y < edge; y++) {
        for (var x = 0; x < edge; x++) {
            let path = textureLoad(paths, ${read}, 0);
            let far = dot(path.rg, path.rg);
            if (far > most) { most = far; best = path.rg; }
            least = min(least, ${shortest});
        }
    }
    return vec4f(best, least, 1.0);
}`;
/** Of eight by eight pixels. Every other one is read, row by row in turn, so only a dot can slip through. */
export const MOTION_BLOCK_WGSL_3D = /* @__PURE__ */ longest(
  '',
  '4',
  'min(at * 8 + vec2i(x * 2 + (y & 1), y * 2), last)',
  'sqrt(far)'
);
/** Of a tile. */
export const MOTION_TILE_WGSL_3D = /* @__PURE__ */ longest(
  PARAMS,
  'i32(params.lens.z) / 8',
  'min(at * edge + vec2i(x, y), last)',
  'path.b'
);
/** Of a tile and the eight around it. */
export const MOTION_AROUND_WGSL_3D = /* @__PURE__ */ longest(
  '',
  '3',
  'clamp(at - 1 + vec2i(x, y), vec2i(0), last)',
  'path.b'
);
/** Full size: the scene, smeared. */
export const MOTION_GATHER_WGSL_3D = /* @__PURE__ */ (() =>
  PARAMS +
  /* wgsl */ `
@group(0) @binding(1) var sceneTexture: texture_2d<f32>;
@group(0) @binding(2) var paths: texture_2d<f32>;
@group(0) @binding(3) var tiles: texture_2d<f32>;
@group(0) @binding(4) var linearSampler: sampler;
const TAPS = 12;
/** 1 where a is in front of b, going down to 0 as it falls behind by a fiftieth of its distance. */
fn before(a: f32, b: f32) -> f32 { return clamp(1.0 - (a - b) / (0.02 * min(a, b)), 0.0, 1.0); }
fn cone(far: f32, long: f32) -> f32 { return clamp(1.0 - far / long, 0.0, 1.0); }
fn cylinder(far: f32, long: f32) -> f32 { return 1.0 - smoothstep(0.95 * long, 1.05 * long, far); }
fn dither(at: vec2f) -> f32 { return fract(52.9829189 * fract(dot(at, vec2f(0.06711056, 0.00583715)))); }
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let at = vec2i(input.position.xy);
    let scene = textureLoad(sceneTexture, at, 0);
    let noise = dither(input.position.xy) - 0.5;
    // Near the edge of a tile take now this tile, now the next, so that no edge shows.
    let sway = vec2f(noise, dither(input.position.yx + 17.0) - 0.5) * params.lens.z * 0.5;
    let last = vec2i(textureDimensions(tiles)) - 1;
    let around = textureLoad(tiles, clamp(vec2i((input.position.xy + sway) / params.lens.z), vec2i(0), last), 0);
    let main = around.rg;
    let reach = length(main);
    if (reach < 0.5) { return scene; }
    let own = textureLoad(paths, at, 0).rgb;
    if (around.b > reach * 0.75 && distance(own.rg, main) < reach * 0.25) {
        // Everything here moves alike, as when the camera turns: nothing crosses anything, so a plain mean will do.
        var mean = scene.rgb;
        for (var i = 0; i < 8; i++) {
            let t = (f32(i) + 0.5 + noise) / 4.0 - 1.0;
            mean += textureSampleLevel(sceneTexture, linearSampler, input.uv + own.rg * t / params.size.xy, 0.0).rgb;
        }
        return vec4f(mean / 9.0, scene.a);
    }
    let mine = max(length(own.rg), 0.5);
    // Half of the taps follow the pixel's own path where it has one, so that two movements in one tile both show.
    let side = select(main, own.rg, mine > 0.5);
    let whole = vec2i(params.size.xy) - 1;
    var weight = 1.0 / mine;
    var sum = scene.rgb * weight;
    for (var i = 0; i < TAPS; i++) {
        let t = (f32(i) + 0.5 + noise) / f32(TAPS) * 2.0 - 1.0;
        let path = select(main, side, (i & 1) == 1);
        let there = clamp(vec2i(round(input.position.xy - 0.5 + path * t)), vec2i(0), whole);
        let other = textureLoad(paths, there, 0).rgb;
        let far = abs(t) * length(path);
        let theirs = max(length(other.rg), 0.5);
        let w = before(other.b, own.b) * cone(far, theirs) + before(own.b, other.b) * cone(far, mine)
            + cylinder(far, theirs) * cylinder(far, mine) * 2.0;
        sum += textureLoad(sceneTexture, there, 0).rgb * w;
        weight += w;
    }
    return vec4f(sum / weight, scene.a);
}`)();

const product = new Float64Array(16),
  wasMatrix = new Float64Array(16),
  inverseMatrix = new Float64Array(16);
/** The edge of a tile that no smear reaches past, in pixels: a multiple of eight. */
export function motionTile3D(maxLength: number, height: number): number {
  return Math.max(Math.ceil((maxLength * height) / 8), 1) * 8;
}
export function writeMotionParams3D(
  out: Float32Array,
  frame: Float32Array,
  width: number,
  height: number,
  settings: MotionBlur3D,
  inverseProjection: Float32Array
): void {
  const { viewProjection: now, previousViewProjection: was, inverseViewProjection: inverse } = FX_FRAME_3D;
  let still = true;
  for (let i = 0; i < 16 && still; i++) still = frame[now + i] === frame[was + i];
  // Far from the origin the product of a matrix and its inverse is not quite one; a camera at rest must be at rest.
  if (still) for (let i = 0; i < 16; i++) product[i] = i % 5 === 0 ? 1 : 0;
  else {
    for (let i = 0; i < 16; i++) {
      wasMatrix[i] = frame[was + i]!;
      inverseMatrix[i] = frame[inverse + i]!;
    }
    mat4Multiply(product, wasMatrix, inverseMatrix);
  }
  out.set(product, 0);
  out[16] = width;
  out[17] = height;
  out[18] = settings.shutter * 0.5;
  out[19] = Math.max(settings.maxLength * height, 1);
  // Parallel cameras have constant clip W. Read both rows, including X/Y for oblique clip planes.
  for (let i = 0; i < 4; i++) {
    out[24 + i] = inverseProjection[4 * i + 2]!;
    out[28 + i] = inverseProjection[4 * i + 3]!;
  }
  out[22] = motionTile3D(settings.maxLength, height);
  out[23] = 0;
}

/** The settings a frame has, or undefined without motion blur. */
function asked(value: MotionBlur3D | undefined): MotionBlur3D | undefined {
  if (value === undefined || value === null) return undefined;
  if (!(value instanceof MotionBlur3D))
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'postProcess.motionBlur must come from createMotionBlur3D, or be undefined'
    );
  return value.enabled && value.shutter > 0 ? value : undefined;
}
const PICTURE: GPUTextureFormat = 'rgba16float';
/** Motion blur as a step of the chain. */
export function makeMotionBlur3D(): PostEffect3D {
  const program = (name: string, label: string, wgsl: string, bindings: readonly FxBinding3D[]) =>
    new FxPass3D(name, label, wgsl, bindings, PICTURE);
  const path = program('path', 'motion-path', MOTION_PATH_WGSL_3D, ['uniform', 'texture', 'depth']),
    block = program('block', 'motion-tiles', MOTION_BLOCK_WGSL_3D, ['texture']),
    tile = program('tile', 'motion-tiles', MOTION_TILE_WGSL_3D, ['uniform', 'texture']),
    around = program('around', 'motion-tiles', MOTION_AROUND_WGSL_3D, ['texture']),
    gather = program('gather', 'motion-blur', MOTION_GATHER_WGSL_3D, [
      'uniform',
      'texture',
      'texture',
      'texture',
      'sampler'
    ]);
  const passes = [path, block, tile, around, gather],
    params = new Float32Array(MOTION_PARAMS_FLOATS_3D),
    list: PostResource3D[] = [],
    cuts = new SeenCuts3D();
  return {
    key: 'motionBlur',
    stage: 'hdr',
    order: -1,
    active: settings => asked(settings.motionBlur) !== undefined,
    needs: () => POST_NEEDS_3D.depth | POST_NEEDS_3D.velocity,
    warm(maker) {
      for (const pass of passes) pass.warm(maker);
    },
    record(c) {
      const settings = asked(c.settings.motionBlur);
      if (!settings) return;
      if (cuts.take(c.view, settings)) return;
      const { width, height } = c;
      writeMotionParams3D(params, c.frame, width, height, settings, c.inverseProjection);
      const uniform = c.uniform('params', params),
        w = Math.ceil(width / 8),
        h = Math.ceil(height / 8),
        edge = params[22]! / 8,
        tw = Math.ceil(w / edge),
        th = Math.ceil(h / edge);
      const paths = c.scratch('paths', width, height, PICTURE),
        blocks = c.scratch('blocks', w, h, PICTURE),
        tiles = c.scratch('tiles', tw, th, PICTURE),
        arounds = c.scratch('arounds', tw, th, PICTURE);
      list.length = 3;
      list[0] = uniform;
      list[1] = c.velocity;
      list[2] = c.depth;
      path.draw(c, paths, width, height, list);
      list.length = 1;
      list[0] = paths;
      block.draw(c, blocks, w, h, list);
      list.length = 2;
      list[0] = uniform;
      list[1] = blocks;
      tile.draw(c, tiles, tw, th, list);
      list.length = 1;
      list[0] = tiles;
      around.draw(c, arounds, tw, th, list);
      list.length = 5;
      list[0] = uniform;
      list[1] = c.color;
      list[2] = paths;
      list[3] = arounds;
      list[4] = c.linear;
      gather.draw(c, c.write(), width, height, list);
      list.length = 0;
    },
    forgetView: view => cuts.forget(view),
    forgetDevice() {
      for (const pass of passes) pass.forget();
      cuts.clear();
    },
    dispose() {}
  };
}
