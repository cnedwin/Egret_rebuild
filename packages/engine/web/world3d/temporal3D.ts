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
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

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
/** A view-projection matrix (OpenGL clip space) whose picture lies `x` pixels right and `y` down of the one given. */
export function shiftProjection3D(
  out: Float32Array,
  matrix: ArrayLike<number>,
  x: number,
  y: number,
  width: number,
  height: number
): Float32Array {
  const right = (2 * x) / width,
    up = (-2 * y) / height;
  for (let column = 0; column < 16; column += 4) {
    const w = matrix[column + 3]!;
    out[column] = matrix[column]! + right * w;
    out[column + 1] = matrix[column + 1]! + up * w;
    out[column + 2] = matrix[column + 2]!;
    out[column + 3] = w;
  }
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

/** Marks a pixel whose motion nobody wrote. What the scene writes stays below 2 screens; anything from there on is a mark. */
export const UNWRITTEN_VELOCITY_3D = 8;

/**
 * Noise from 0 to 1 for effects that leave out pixels, such as hair and fading foliage: even over neighbours in one
 * frame and even over the frames of one pixel, so that the gathered picture is smooth. `pixel` is `position.xy` of the
 * fragment; `frameNumber` is 0 when nothing gathers the frames, and the pattern then stands still. After J. Jimenez,
 * "Next Generation Post Processing in Call of Duty: Advanced Warfare" (SIGGRAPH 2014).
 */
export const TEMPORAL_NOISE_WGSL_3D = /* wgsl */ `
fn temporalNoise(pixel: vec2f, frameNumber: f32) -> f32 {
    let at = floor(pixel) + 5.588238 * (frameNumber % 64.0);
    return fract(52.9829189 * fract(dot(at, vec2f(0.06711056, 0.00583715))));
}`;

/** Floats of the uniform block both passes read. */
export const TEMPORAL_PARAMS_FLOATS_3D = 44;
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
const TRIANGLE = /* wgsl */ `
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
    return vec4f(f32((index << 1u) & 2u) * 2.0 - 1.0, f32(index & 2u) * 2.0 - 1.0, 0.0, 1.0);
}`;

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
${TRIANGLE}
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
fn fragmentMain(@builtin(position) position: vec4f) -> Gathered {
    let uv = position.xy * temporal.shown.zw;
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
        else { history = textureLoad(historyColor, vec2i(position.xy), 0); }
        // Read the memory at a dithered place: rounding would leave it behind when the picture creeps.
        let dither = fract(vec2f(0.754877669, 0.569840296) * temporal.shift.w
            + fract(52.9829189 * fract(dot(position.xy, vec2f(0.06711056, 0.00583715)))));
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
${TRIANGLE}
@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let pixel = vec2i(position.xy);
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

// ---- the passes ---------------------------------------------------------------------

/** What one view gives for a frame: its matrices without any shift, and the two sizes. */
export interface TemporalView3D {
  /** Projection times view, column-major, in OpenGL clip space. */
  readonly viewProjection: ArrayLike<number>;
  readonly projection: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
}
interface Kept {
  color: GPUTexture;
  colorView: GPUTextureView;
  memory: GPUTexture;
  memoryView: GPUTextureView;
}
/** Begins a full-screen pass; the renderer passes one that times it. */
export type TemporalPass3D = (
  encoder: GPUCommandEncoder,
  request: GPURenderPassDescriptor,
  stage: 'temporal' | 'temporal-sharpen',
  width: number,
  height: number
) => GPURenderPassEncoder;

const UNIFORM = 0x40,
  COPY_DST = 0x08,
  RENDER_ATTACHMENT = 0x10,
  TEXTURE_BINDING = 0x04,
  TEXTURE_COPY_DST = 0x02,
  FRAGMENT = 0x2;
const HISTORY: GPUTextureFormat = 'rgba16float',
  MEMORY: GPUTextureFormat = 'rg32uint';

/** Layouts and pipelines, shared by the views of a device. */
class TemporalPipelines3D {
  readonly resolveLayout: GPUBindGroupLayout;
  readonly sharpenLayout: GPUBindGroupLayout;
  readonly resolve: GPURenderPipeline;
  readonly sharpen = new Map<GPUTextureFormat, GPURenderPipeline>();
  readonly sampler: GPUSampler;
  readonly depthSampler: GPUSampler;
  readonly none: GPUTexture;
  readonly noneView: GPUTextureView;
  readonly #sharpenModule: GPUShaderModule;

  constructor(
    readonly device: GPUDevice,
    readonly memory: WebGPUMemoryTracker3D
  ) {
    this.resolveLayout = device.createBindGroupLayout({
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
    });
    this.sharpenLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: FRAGMENT, buffer: {} },
        { binding: 1, visibility: FRAGMENT, texture: { sampleType: 'unfilterable-float' } }
      ]
    });
    const module = device.createShaderModule({ label: 'temporal/resolve', code: TEMPORAL_RESOLVE_WGSL_3D });
    this.resolve = device.createRenderPipeline({
      label: 'temporal/resolve',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.resolveLayout] }),
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format: HISTORY }, { format: MEMORY }] },
      primitive: { topology: 'triangle-list' }
    });
    this.#sharpenModule = device.createShaderModule({ label: 'temporal/sharpen', code: TEMPORAL_SHARPEN_WGSL_3D });
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    });
    this.depthSampler = device.createSampler({ addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    // Stands in for a velocity target that the scene did not draw: every pixel then moves with the camera alone.
    this.none = memory.texture(device, 'post', {
      size: [1, 1],
      format: 'rg16float',
      usage: TEXTURE_BINDING | TEXTURE_COPY_DST
    });
    // 8 as two half floats.
    device.queue.writeTexture({ texture: this.none }, new Uint16Array([0x4800, 0x4800]), {}, [1, 1]);
    this.noneView = this.none.createView();
  }
  sharpenPipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.sharpen.get(format);
    if (!pipeline) {
      const module = this.#sharpenModule;
      pipeline = this.device.createRenderPipeline({
        label: 'temporal/sharpen',
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.sharpenLayout] }),
        vertex: { module, entryPoint: 'vertexMain' },
        fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
        primitive: { topology: 'triangle-list' }
      });
      this.sharpen.set(format, pipeline);
    }
    return pipeline;
  }
  dispose(): void {
    this.memory.destroy(this.none);
  }
}
export function createTemporalPipelines3D(device: GPUDevice, memory: WebGPUMemoryTracker3D): TemporalPipelines3D {
  return new TemporalPipelines3D(device, memory);
}
export type { TemporalPipelines3D };

const sameMatrix = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * The gathered frames of one view. For every frame: `begin` before the scene is drawn, which gives the shift to draw it
 * with, and `record` once color, depth and velocity are there. A frame that is begun and not recorded changes nothing.
 */
export class TemporalHistory3D {
  /** The shift of this frame in drawn pixels, x right and y down. */
  readonly shift = new Float32Array(2);
  /** The shift of this frame and of the one before, in clip space: x, y, x before, y before. */
  readonly clipShift = new Float32Array(4);
  /** Whether the frame just begun has earlier frames to build on. */
  continues = false;
  readonly #pipelines: TemporalPipelines3D;
  readonly #kept: (Kept | undefined)[] = [undefined, undefined];
  #current = 0;
  #width = 0;
  #height = 0;
  #outputWidth = 0;
  #outputHeight = 0;
  #recorded = false;
  #resets = -1;
  #phase = 0;
  readonly #viewProjection = new Float64Array(16);
  readonly #inverse = new Float64Array(16);
  readonly #reproject = new Float64Array(16);
  readonly #before = new Float64Array(16);
  #parallel = false;
  readonly #params = new Float32Array(TEMPORAL_PARAMS_FLOATS_3D);
  readonly #buffer: GPUBuffer;
  readonly #resolveGroups: (GPUBindGroup | undefined)[] = [undefined, undefined];
  readonly #sharpenGroups: (GPUBindGroup | undefined)[] = [undefined, undefined];
  #color: GPUTextureView | undefined;
  #depth: GPUTextureView | undefined;
  #velocity: GPUTextureView | undefined;
  // One request of each kind, filled in for every frame.
  readonly #targets = [
    { view: undefined as unknown as GPUTextureView, loadOp: 'clear' as const, storeOp: 'store' as const },
    { view: undefined as unknown as GPUTextureView, loadOp: 'clear' as const, storeOp: 'store' as const }
  ];
  readonly #resolveRequest = { label: 'temporal/resolve', colorAttachments: this.#targets };
  readonly #output = {
    view: undefined as unknown as GPUTextureView,
    loadOp: 'clear' as const,
    storeOp: 'store' as const
  };
  readonly #sharpenRequest = { label: 'temporal/sharpen', colorAttachments: [this.#output] };

  constructor(pipelines: TemporalPipelines3D) {
    this.#pipelines = pipelines;
    this.#buffer = pipelines.memory.buffer(pipelines.device, 'post', {
      size: TEMPORAL_PARAMS_FLOATS_3D * 4,
      usage: UNIFORM | COPY_DST
    });
  }
  /** Forget the frames gathered so far. */
  reset(): void {
    this.#recorded = false;
  }
  /** Start a frame: choose its shift, and find whether what was gathered still fits. */
  begin(view: TemporalView3D, settings: TemporalAA3D): void {
    const { width, height, outputWidth, outputHeight, projection } = view;
    if (this.#resets !== settings.resets) this.#recorded = false;
    this.#resets = settings.resets;
    // A new drawn size keeps the history, whose size is the output's, so that adaptive quality does not start over.
    if (outputWidth !== this.#outputWidth || outputHeight !== this.#outputHeight) this.release();
    this.#outputWidth = outputWidth;
    this.#outputHeight = outputHeight;
    this.#width = width;
    this.#height = height;
    // The last row tells a parallel projection; changing between the two starts over.
    const parallel = projection[11] === 0;
    if (parallel !== this.#parallel) this.#recorded = false;
    this.#parallel = parallel;
    for (let i = 0; i < 16; i++) this.#viewProjection[i] = view.viewProjection[i]!;
    const p = this.#params;
    if (this.#recorded && !sameMatrix(this.#before, this.#viewProjection)) {
      if (mat4Invert(this.#inverse, this.#viewProjection)) mat4Multiply(this.#reproject, this.#before, this.#inverse);
      else this.#recorded = false;
      for (let i = 0; i < 16; i++) p[i] = this.#reproject[i]!;
    } else for (let i = 0; i < 16; i++) p[i] = i % 5 === 0 ? 1 : 0;
    this.continues = this.#recorded;
    const phases = temporalPhases3D(width, outputWidth);
    this.#phase++;
    temporalJitter3D(this.shift, this.#phase, phases);
    const clip = this.clipShift;
    clip[2] = clip[0]!;
    clip[3] = clip[1]!;
    clip[0] = (2 * this.shift[0]!) / width;
    clip[1] = (-2 * this.shift[1]!) / height;

    // Clip depth is 2 * depth - 1. In perspective it is -A + B / distance; in parallel it falls evenly with distance.
    const a = projection[10]!,
      b = projection[14]!;
    p[16] = parallel ? -1 : 2 / b;
    p[17] = parallel ? 1.000001 : (a - 1) / b;
    p[18] = parallel ? 1 : 0;
    p[19] = 0;
    p[20] = width;
    p[21] = height;
    p[22] = 1 / width;
    p[23] = 1 / height;
    p[24] = outputWidth;
    p[25] = outputHeight;
    p[26] = 1 / outputWidth;
    p[27] = 1 / outputHeight;
    p[28] = this.shift[0]!;
    p[29] = this.shift[1]!;
    p[30] = this.continues ? 1 : 0;
    p[31] = this.#phase % 1024;
    // The weight a frame adds to a pixel on average: the area under the kernel, over the output pixels a sample serves.
    const falloff = 3.2,
      ratio = outputWidth / width,
      each = Math.PI / falloff / (ratio * ratio);
    p[32] = 20;
    p[33] = 3;
    p[34] = 8;
    p[35] = settings.sharpness;
    p[36] = falloff;
    p[37] = 1.6;
    p[38] = each;
    p[39] = each * 3;
    p[40] = 0.9;
    p[41] = 2;
    p[42] = -0.75;
    p[43] = 1.08;
  }
  /** Record both passes: the frame joins the history, and `output`, of the output's size, gets the finished picture. */
  record(
    encoder: GPUCommandEncoder,
    color: GPUTextureView,
    depth: GPUTextureView,
    velocity: GPUTextureView | undefined,
    output: GPUTextureView,
    outputFormat: GPUTextureFormat,
    pass: TemporalPass3D
  ): void {
    const { device, resolveLayout, sharpenLayout, sampler, depthSampler, noneView } = this.#pipelines;
    const moving = velocity ?? noneView,
      width = this.#outputWidth,
      height = this.#outputHeight;
    const before = this.kept(this.#current),
      next = this.#current ^ 1,
      after = this.kept(next);
    if (this.#color !== color || this.#depth !== depth || this.#velocity !== moving) {
      this.#resolveGroups.fill(undefined);
      this.#color = color;
      this.#depth = depth;
      this.#velocity = moving;
    }
    this.#resolveGroups[next] ??= device.createBindGroup({
      layout: resolveLayout,
      entries: [
        { binding: 0, resource: { buffer: this.#buffer } },
        { binding: 1, resource: color },
        { binding: 2, resource: depth },
        { binding: 3, resource: moving },
        { binding: 4, resource: before.colorView },
        { binding: 5, resource: before.memoryView },
        { binding: 6, resource: sampler },
        { binding: 7, resource: depthSampler }
      ]
    });
    this.#sharpenGroups[next] ??= device.createBindGroup({
      layout: sharpenLayout,
      entries: [
        { binding: 0, resource: { buffer: this.#buffer } },
        { binding: 1, resource: after.colorView }
      ]
    });
    device.queue.writeBuffer(this.#buffer, 0, this.#params);
    this.#targets[0]!.view = after.colorView;
    this.#targets[1]!.view = after.memoryView;
    const resolve = pass(encoder, this.#resolveRequest, 'temporal', width, height);
    resolve.setPipeline(this.#pipelines.resolve);
    resolve.setBindGroup(0, this.#resolveGroups[next]!);
    resolve.draw(3);
    resolve.end();
    this.#output.view = output;
    const sharpen = pass(encoder, this.#sharpenRequest, 'temporal-sharpen', width, height);
    sharpen.setPipeline(this.#pipelines.sharpenPipeline(outputFormat));
    sharpen.setBindGroup(0, this.#sharpenGroups[next]!);
    sharpen.draw(3);
    sharpen.end();
    this.#current = next;
    this.#before.set(this.#viewProjection);
    this.#recorded = true;
  }
  private kept(index: number): Kept {
    let kept = this.#kept[index];
    if (!kept) {
      const { device, memory } = this.#pipelines,
        size = [this.#outputWidth, this.#outputHeight],
        usage = RENDER_ATTACHMENT | TEXTURE_BINDING;
      kept = memory.prepare(() => {
        const color = memory.texture(device, 'post', { label: 'temporal/history', size, format: HISTORY, usage }),
          past = memory.texture(device, 'post', { label: 'temporal/memory', size, format: MEMORY, usage });
        return { color, colorView: color.createView(), memory: past, memoryView: past.createView() };
      });
      this.#kept[index] = kept;
    }
    return kept;
  }
  private release(): void {
    this.#recorded = false;
    for (let i = 0; i < 2; i++) {
      const kept = this.#kept[i];
      if (kept) {
        this.#pipelines.memory.destroy(kept.color);
        this.#pipelines.memory.destroy(kept.memory);
      }
      this.#kept[i] = this.#resolveGroups[i] = this.#sharpenGroups[i] = undefined;
    }
  }
  dispose(): void {
    this.release();
    this.#pipelines.memory.destroy(this.#buffer);
  }
}
