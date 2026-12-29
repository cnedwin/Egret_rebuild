// SPDX-License-Identifier: Apache-2.0
// Temporal anti-aliasing and upscaling for WebGPU: the shift of the camera from frame to frame, the pass that gathers
// the frames into one steady picture of the output's size, and the pass that sharpens it.
//
// Written from published descriptions, not from their code: B. Karis, "High-Quality Temporal Supersampling" (SIGGRAPH
// 2014 course); M. Salvi, "An Excursion in Temporal Supersampling" (GDC 2016); J. Jimenez, "Filmic SMAA" (SIGGRAPH 2016
// course), for the five-tap history filter; L. Yang, S. Liu and M. Salvi, "A Survey of Temporal Antialiasing
// Techniques" (2020); and the public overview of contrast-adaptive sharpening by AMD.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { mat4Invert, mat4Multiply } from '../../rendering/world3d/math3D.js';
import type { PostContext3D, PostEffect3D, PostFrame3D, PostWarmup3D } from './postEffects3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import { POST_NEEDS_3D } from './postPass3D.js';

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

// ---- shaders ------------------------------------------------------------------------

/** Floats of the uniform block both passes read. */
const PARAMS_FLOATS = 44;
const PARAMS = /* wgsl */ `
struct Temporal {
    reproject: mat4x4f, // clip space of this frame to clip space of the frame before, both without the shift
    inverseDepth: vec4f, // xy: 1/distance = x * depth + y; z: 1 for a parallel projection, whose depth is linear
    drawn: vec4f, // size the scene was drawn at, and one over it
    shown: vec4f, // size of the output, and one over it
    shift: vec4f, // xy: shift of this frame in drawn pixels; z: 1 when there is a history; w: noise phase
    limits: vec4f, // x: most weight gathered at rest, y: when moving; z: frames a thin thing is remembered; w: sharpness
    kernel: vec4f, // x: falloff in output pixels once enough is gathered, y: in drawn pixels before; z: weight of a frame
    kernel2: vec4f, // xy: from where to where a change of brightness counts, against the unrest of the place; z: slope of
    // the cubic that reads the history; w: how much nearer a neighbour must be to lend its motion
}
@group(0) @binding(0) var<uniform> temporal: Temporal;`;
/**
 * Gathers the frames. The history holds colors squeezed into 0..1, which keeps one bright sample from ruling a pixel,
 * and in alpha the weight gathered so far. The memory beside it holds, packed, the nearest distance, the motion, and how
 * sure it is that something thinner than a drawn pixel lives here: such a thing is missed by most shifted frames, and
 * without the memory the history would be cut back to what is behind it every time.
 */
export const TEMPORAL_RESOLVE_WGSL_3D = /* wgsl */ `
${PARAMS}
@group(0) @binding(1) var sceneColor: texture_2d<f32>;
@group(0) @binding(2) var sceneDepth: texture_depth_2d;
@group(0) @binding(3) var sceneVelocity: texture_2d<f32>;
@group(0) @binding(4) var historyColor: texture_2d<f32>;
@group(0) @binding(5) var historyMemory: texture_2d<u32>;
@group(0) @binding(6) var historySampler: sampler;
@group(0) @binding(7) var depthSampler: sampler;
fn squeeze(color: vec3f) -> vec3f {
    let c = clamp(color, vec3f(0.0), vec3f(1000.0));
    return c / (1.0 + max(c.r, max(c.g, c.b)));
}
fn toOpponent(c: vec3f) -> vec3f {
    return vec3f(dot(c, vec3f(0.25, 0.5, 0.25)), dot(c, vec3f(0.5, 0.0, -0.5)), dot(c, vec3f(-0.25, 0.5, -0.25)));
}
fn fromOpponent(c: vec3f) -> vec3f {
    let t = c.x - c.z;
    return vec3f(t + c.y, c.x + c.z, t - c.y);
}
// One over the distance is linear over the screen across a plane, so a plane seen edge on is not taken for an edge.
fn nearness(depth: f32) -> f32 {
    return max(temporal.inverseDepth.x * depth + temporal.inverseDepth.y, 6.2e-5);
}
// Motion in output pixels, kept as signed square roots in 8 bits: fine near 0, up to 64 pixels.
fn packMotion(motion: vec2f) -> u32 {
    let root = sign(motion) * sqrt(min(abs(motion) / 64.0, vec2f(1.0)));
    let steps = vec2u(vec2i(round(root * 127.0)) + vec2i(128));
    return (steps.x << 8u) | steps.y;
}
fn unpackMotion(bits: u32) -> vec2f {
    let root = (vec2f(f32((bits >> 8u) & 255u), f32(bits & 255u)) - 128.0) / 127.0;
    return sign(root) * root * root * 64.0;
}
fn packNearness(value: f32) -> u32 { return pack2x16float(vec2f(value, 0.0)); }
fn packLevel(value: f32) -> u32 { return u32(sqrt(saturate(value)) * 255.0 + 0.5); }
fn unpackLevel(bits: u32) -> f32 { let root = f32(bits) / 255.0; return root * root; }
fn unpackNearness(bits: u32) -> f32 { return unpack2x16float(bits).x; }

// A cubic (Catmull-Rom when its slope is -0.5) from five bilinear taps: the corners, which carry almost nothing, are left out.
fn sampleHistory(uv: vec2f) -> vec4f {
    let at = uv * temporal.shown.xy;
    let middle = floor(at - 0.5) + 0.5;
    let f = at - middle;
    let a = temporal.kernel2.z;
    let g = 1.0 - f;
    let w0 = a * f * g * g;
    let w1 = 1.0 + f * f * ((a + 2.0) * f - (a + 3.0));
    let w2 = 1.0 + g * g * ((a + 2.0) * g - (a + 3.0));
    let w3 = a * g * f * f;
    let w12 = w1 + w2;
    let p0 = (middle - 1.0) * temporal.shown.zw;
    let p12 = (middle + w2 / w12) * temporal.shown.zw;
    let p3 = (middle + 2.0) * temporal.shown.zw;
    let up = w12.x * w0.y;
    let left = w0.x * w12.y;
    let centre = w12.x * w12.y;
    let right = w3.x * w12.y;
    let down = w12.x * w3.y;
    let tapUp = textureSampleLevel(historyColor, historySampler, vec2f(p12.x, p0.y), 0.0).rgb;
    let tapLeft = textureSampleLevel(historyColor, historySampler, vec2f(p0.x, p12.y), 0.0).rgb;
    let tapCentre = textureSampleLevel(historyColor, historySampler, p12, 0.0);
    let tapRight = textureSampleLevel(historyColor, historySampler, vec2f(p3.x, p12.y), 0.0).rgb;
    let tapDown = textureSampleLevel(historyColor, historySampler, vec2f(p12.x, p3.y), 0.0).rgb;
    let sum = tapUp * up + tapLeft * left + tapCentre.rgb * centre + tapRight * right + tapDown * down;
    // Beside an edge the filter overshoots, and frame after frame that would build up to a dark or bright line.
    let low = min(tapCentre.rgb, min(min(tapUp, tapLeft), min(tapRight, tapDown)));
    let high = max(tapCentre.rgb, max(max(tapUp, tapLeft), max(tapRight, tapDown)));
    let spare = min((high - low) * 0.15, low);
    return vec4f(clamp(sum / (up + left + centre + right + down), low - spare, high + spare), tapCentre.a);
}

struct Gathered {
    @location(0) color: vec4f,
    @location(1) memory: vec2u,
}
@fragment
fn fragmentMain(input: VertexOutput) -> Gathered {
    let position = input.position.xy;
    let uv = position * temporal.shown.zw;
    let last = vec2i(temporal.drawn.xy) - vec2i(1);
    // The centre of drawn pixel i shows what lies at i + 0.5 - shift.
    let shifted = uv * temporal.drawn.xy + temporal.shift.xy;
    let pixel = vec2i(floor(shifted));
    let offset = shifted - (vec2f(pixel) + 0.5);
    let ratio = temporal.shown.x * temporal.drawn.z;

    // Three weighings of the samples around the pixel: the narrow one fills the history, the wide one a pixel that has
    // none, and the even one tells how the colors spread. Reading is what costs here, so the colors are the pixel, its
    // four sides and the one corner the output pixel leans to, and the depths come four at a time.
    let lean = select(vec2f(-1.0), vec2f(1.0), offset >= vec2f(0.0));
    let centre = (vec2f(pixel) + 0.5) * temporal.drawn.zw;
    let narrow = temporal.kernel.x * ratio * ratio;
    var narrowSum = vec3f(0.0);
    var wideSum = vec3f(0.0);
    var mean = vec3f(0.0);
    var square = vec3f(0.0);
    var weights = vec3f(0.0);
    var low = vec3f(1.0);
    var high = vec3f(-1.0);
${['vec2f(0.0)', 'vec2f(-1.0, 0.0)', 'vec2f(1.0, 0.0)', 'vec2f(0.0, -1.0)', 'vec2f(0.0, 1.0)', 'lean']
  .map(
    step => `    {
        let step = ${step};
        let c = toOpponent(squeeze(textureSampleLevel(sceneColor, historySampler, centre + step * temporal.drawn.zw, 0.0).rgb));
        let away = step - offset;
        let w = exp(-dot(away, away) * vec3f(narrow, temporal.kernel.y, 0.7));
        weights += w;
        narrowSum += c * w.x;
        wideSum += c * w.y;
        mean += c * w.z;
        square += c * c * w.z;
        low = min(low, c);
        high = max(high, c);
    }`
  )
  .join('\n')}
    // Each gather gives four depths: below left, below right, above right, above left.
    let corner = temporal.drawn.zw * 0.5;
    let g0 = textureGather(sceneDepth, depthSampler, centre - corner);
    let g1 = textureGather(sceneDepth, depthSampler, centre + vec2f(corner.x, -corner.y));
    let g2 = textureGather(sceneDepth, depthSampler, centre + vec2f(-corner.x, corner.y));
    let g3 = textureGather(sceneDepth, depthSampler, centre + corner);
    let n4 = nearness(g0.y);
    var nearest = n4;
    var nearestPixel = pixel;
    let around = vec4f(nearness(g0.x), nearness(g1.y), nearness(g0.z), nearness(g3.x)); // left, right, above, below
    let diagonal = vec4f(nearness(g0.w), nearness(g1.z), nearness(g2.x), nearness(g3.y));
    let bends = vec4f(around.x + around.y, around.z + around.w, diagonal.x + diagonal.w, diagonal.y + diagonal.z)
        - 2.0 * n4;
    if (around.x > nearest) { nearest = around.x; nearestPixel = pixel + vec2i(-1, 0); }
    if (around.y > nearest) { nearest = around.y; nearestPixel = pixel + vec2i(1, 0); }
    if (around.z > nearest) { nearest = around.z; nearestPixel = pixel + vec2i(0, -1); }
    if (around.w > nearest) { nearest = around.w; nearestPixel = pixel + vec2i(0, 1); }
    if (diagonal.x > nearest) { nearest = diagonal.x; nearestPixel = pixel + vec2i(-1, -1); }
    if (diagonal.y > nearest) { nearest = diagonal.y; nearestPixel = pixel + vec2i(1, -1); }
    if (diagonal.z > nearest) { nearest = diagonal.z; nearestPixel = pixel + vec2i(-1, 1); }
    if (diagonal.w > nearest) { nearest = diagonal.w; nearestPixel = pixel + vec2i(1, 1); }
    // Only something clearly nearer lends its motion: blades of grass side by side each keep their own.
    if (nearest < n4 * temporal.kernel2.w) { nearestPixel = pixel; }
    nearestPixel = clamp(nearestPixel, vec2i(0), last);
    let nearestDepth = textureLoad(sceneDepth, nearestPixel, 0);
    // A plane has no second difference; whatever has one is an edge, or thinner than a pixel.
    let curved = abs(bends);
    let bend = max(max(curved.x, curved.y), max(curved.z, curved.w));
    let edge = smoothstep(0.004, 0.02, bend / nearest);

    // Motion of the nearest thing around, so that the soft rim of a moving shape goes along with it.
    let clip = vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, nearestDepth * 2.0 - 1.0, 1.0);
    let before = temporal.reproject * clip;
    var motion = uv - vec2f(before.x / before.w * 0.5 + 0.5, 0.5 - before.y / before.w * 0.5);
    let written = textureLoad(sceneVelocity, nearestPixel, 0).xy;
    if (abs(written.x) < 2.0) { motion = written; }
    let previousUv = uv - motion;
    let motionPixels = motion * temporal.shown.xy;
    let speed = length(motionPixels);

    let spread = 1.0 / weights.z;
    mean *= spread;
    let deviation = sqrt(max(square * spread - mean * mean, vec3f(0.0)));

    var level = mean.x;
    var unrest = deviation.x;
    var history = vec4f(0.0);
    var thin = edge;
    var sure = edge;
    var covered = 1.0;
    let onScreen = all(previousUv > vec2f(0.0)) && all(previousUv < vec2f(1.0));
    if (temporal.shift.z > 0.5 && onScreen) {
        // At rest every pixel of the history is its own; the filter would give the same.
        if (speed > 0.004) { history = sampleHistory(previousUv); }
        else { history = textureLoad(historyColor, vec2i(position), 0); }
        // Read the memory at a dithered place: rounding would leave it behind when the picture creeps.
        let dither = fract(vec2f(0.754877669, 0.569840296) * temporal.shift.w
            + fract(52.9829189 * fract(dot(position, vec2f(0.06711056, 0.00583715)))));
        let moving = step(0.01, speed);
        let place = previousUv * temporal.shown.xy + (dither - 0.5) * moving;
        let memory = textureLoad(historyMemory, clamp(vec2i(place), vec2i(0), vec2i(temporal.shown.xy) - 1), 0).xy;
        let nearBefore = unpackNearness(memory.x >> 16u);
        // Something else was here: at another distance, and moving another way. Either alone means nothing, since a
        // thin thing comes and goes between frames, and a surface may speed up.
        let expected = select(nearest / max(before.w, 1.0e-4), nearest, temporal.inverseDepth.z > 0.5);
        let apart = length(unpackMotion(memory.x & 0xffffu) - motionPixels);
        covered = 1.0 - smoothstep(0.02, 0.06, abs(nearBefore / expected - 1.0)) * smoothstep(0.75, 2.0, apart);
        // The brightness around the pixel hardly depends on the shift, less so than the colors do on themselves. When it
        // moves all the same, the light changed or something passed, and what was gathered shows the past.
        let levelBefore = unpackLevel(memory.y >> 24u);
        let unrestBefore = unpackLevel((memory.y >> 16u) & 255u);
        unrest = max(unrest, mix(unrestBefore, unrest, 0.2));
        let changed = smoothstep(temporal.kernel2.x, temporal.kernel2.y, abs(level - levelBefore) / (0.012 + unrest));
        level = mix(levelBefore, level, max(0.3, changed));
        covered *= 1.0 - changed;
        let fade = 1.0 / temporal.limits.z;
        thin = max(edge, (f32((memory.y >> 8u) & 255u) / 255.0 - fade * 0.5) * covered);
        sure = (f32(memory.y & 255u) / 255.0) * covered;
    }

    // The kernel narrows as samples gather: the first frame has only its own, wide apart, to fill the picture with.
    let ready = saturate(history.a * covered / temporal.kernel.w);
    let weight = mix(weights.y, weights.x, ready);
    let current = mix(wideSum, narrowSum, ready) / max(weight, 1.0e-6);
    let resting = 1.0 - smoothstep(0.02, 0.3, speed);
    let reach = deviation * mix(1.0, 1.5, resting);
    let boxLow = max(low, mean - reach);
    let boxHigh = min(high, mean + reach);

    var kept = toOpponent(history.rgb);
    // Clip toward the middle of the box rather than onto its faces, which would shift the hue.
    let half = (boxHigh - boxLow) * 0.5 + vec3f(0.002);
    let middle = (boxHigh + boxLow) * 0.5;
    let lead = kept - middle;
    let excess = max(abs(lead.x) / half.x, max(abs(lead.y) / half.y, abs(lead.z) / half.z));
    let clipped = select(kept, middle + lead / max(excess, 1.0), excess > 1.0);
    // While the colors around still show, now and then, what the history holds, a thin thing may keep it.
    sure = select(max(sure - 1.0 / temporal.limits.z, 0.0), 1.0, excess <= 1.05 && covered > 0.5);
    let still = (1.0 - 0.4 * smoothstep(0.1, 0.6, speed)) * (1.0 - smoothstep(4.0, 16.0, speed));
    let hold = thin * smoothstep(0.0, 0.4, sure) * covered * still;
    let cut = length(clipped - kept) * (1.0 - hold);
    kept = mix(clipped, kept, hold);

    var gathered = min(history.a, mix(temporal.limits.y, temporal.limits.x, resting)) * covered;
    gathered *= 1.0 - 0.7 * saturate(cut * 6.0);
    // A frame with no sample near this pixel says little, but never nothing.
    let share = max(weight, 0.02 * temporal.kernel.z);
    var color = fromOpponent(mix(current, kept, gathered / (gathered + share)));
    var total = gathered + share;
    // A value that is not a number would stay in the history and spread.
    if ((bitcast<u32>(color.x + color.y + color.z) & 0x7f800000u) == 0x7f800000u) { color = vec3f(0.0); total = 0.0; }
    var result: Gathered;
    result.color = vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), total);
    result.memory = vec2u((packNearness(nearest) << 16u) | packMotion(motionPixels),
        (packLevel(level) << 24u) | (packLevel(unrest) << 16u) | (u32(saturate(thin) * 255.0 + 0.5) << 8u) | u32(saturate(sure) * 255.0 + 0.5));
    return result;
}`;

/**
 * Sharpens the gathered picture and gives the colors their range back. Each pixel moves away from its four neighbours,
 * but never past the brightest and darkest of them, so an edge gets no halo.
 */
export const TEMPORAL_SHARPEN_WGSL_3D = /* wgsl */ `
${PARAMS}
@group(0) @binding(1) var gathered: texture_2d<f32>;
@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let pixel = vec2i(input.position.xy);
    let last = vec2i(temporal.shown.xy) - vec2i(1);
    let here = textureLoad(gathered, pixel, 0);
    var color = here.rgb;
    if (temporal.limits.w > 0.0) {
        let a = textureLoad(gathered, max(pixel - vec2i(1, 0), vec2i(0)), 0).rgb;
        let b = textureLoad(gathered, min(pixel + vec2i(1, 0), last), 0).rgb;
        let c = textureLoad(gathered, max(pixel - vec2i(0, 1), vec2i(0)), 0).rgb;
        let d = textureLoad(gathered, min(pixel + vec2i(0, 1), last), 0).rgb;
        let low = min(min(a, b), min(c, d));
        let high = max(max(a, b), max(c, d));
        // The strongest negative side weight that keeps the result between 0 and the limits of the neighbours.
        let reach = min(low / (4.0 * high + 0.0001), (1.0 - high) / (4.0 * low - 4.0 - 0.0001) * -1.0);
        let most = max(0.0, min(reach.r, min(reach.g, reach.b)));
        let side = -min(most, 0.1875) * temporal.limits.w;
        color = clamp((color + (a + b + c + d) * side) / (1.0 + 4.0 * side), min(low, here.rgb), max(high, here.rgb));
    }
    let top = min(max(color.r, max(color.g, color.b)), 0.999);
    return vec4f(color / (1.0 - top), 1.0);
}`;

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
  readonly #params = new Float32Array(PARAMS_FLOATS);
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
