// SPDX-License-Identifier: Apache-2.0
// Screen-space reflections: what the picture already shows, seen again in wet ground, polished floors and metal.
// One ray per two by two pixels walks a pyramid of nearest depths, after Y. Uludag, "Hi-Z Screen-Space Cone-Traced
// Reflections", GPU Pro 5 (2014); rougher surfaces read blurrier levels of the scene at the hit, as that text's cones
// do. Rays are not random, so the picture is still when the scene is, and needs no history. Where a ray finds nothing
// the surface keeps the reflection its material already drew, and the two are blended, never cut.
import { World3DError, requireFinite3D } from '../../rendering/world3d/core3D.js';
import { FRAME_EXT_WGSL_3D } from './frameExt3D.js';
import { FX_FRAME_3D, FxPass3D } from './fullscreenFx3D.js';
import type { FxBinding3D } from './fullscreenFx3D.js';
import type { PostContext3D, PostEffect3D, PostResource3D } from './postEffects3D.js';
import { POST_NEEDS_3D } from './postPass3D.js';
import { INDIRECT_LIGHT_WGSL_3D } from './probeShader3D.js';

/** Screen-space reflections to make. */
export interface ScreenReflectionsOptions3D {
  /** How much of a found reflection takes the place of the environment's, 0 to 1. Default 1. */
  readonly intensity?: number;
  /** Surfaces this rough or rougher keep the environment's reflection; it fades out before. Default 0.6. */
  readonly maxRoughness?: number;
  /** How far a reflected ray looks, in world units. Default 60. */
  readonly maxDistance?: number;
  /** How thick things are taken to be behind what the camera sees of them, in world units. Default 0.4. */
  readonly thickness?: number;
}

function share(value: number, field: string): number {
  if (requireFinite3D(value, field) < 0 || value > 1)
    throw new World3DError('WORLD3D_INPUT_INVALID', field + ' is between 0 and 1');
  return value;
}
function above(value: number, field: string): number {
  if (requireFinite3D(value, field) <= 0) throw new World3DError('WORLD3D_INPUT_INVALID', field + ' is more than 0');
  return value;
}

/** Settings of screen-space reflections, for `renderer.postProcess.reflections`. They may change at any time. */
export class ScreenReflections3D {
  enabled = true;
  #intensity = 1;
  #maxRoughness = 0.6;
  #maxDistance = 60;
  #thickness = 0.4;
  constructor(options: ScreenReflectionsOptions3D = {}) {
    if (options.intensity !== undefined) this.intensity = options.intensity;
    if (options.maxRoughness !== undefined) this.maxRoughness = options.maxRoughness;
    if (options.maxDistance !== undefined) this.maxDistance = options.maxDistance;
    if (options.thickness !== undefined) this.thickness = options.thickness;
  }
  get intensity(): number {
    return this.#intensity;
  }
  set intensity(value: number) {
    this.#intensity = share(value, 'reflections.intensity');
  }
  get maxRoughness(): number {
    return this.#maxRoughness;
  }
  set maxRoughness(value: number) {
    this.#maxRoughness = share(value, 'reflections.maxRoughness');
  }
  get maxDistance(): number {
    return this.#maxDistance;
  }
  set maxDistance(value: number) {
    this.#maxDistance = above(value, 'reflections.maxDistance');
  }
  get thickness(): number {
    return this.#thickness;
  }
  set thickness(value: number) {
    this.#thickness = above(value, 'reflections.thickness');
  }
}
/** Makes the settings of screen-space reflections. */
export function createScreenReflections3D(options: ScreenReflectionsOptions3D = {}): ScreenReflections3D {
  return new ScreenReflections3D(options);
}

/** Levels of the nearest-depth pyramid: its last cell covers 64 pixels. Level 0 is the depth texture itself. */
const DEPTH_LEVELS = 6;
/** Levels of the blurred scene, from half size down. */
const COLOR_LEVELS = 6;

export const REFLECTION_PARAMS_FLOATS_3D = 64;
const PARAMS = /* wgsl */ `
struct Params {
    viewProjection: mat4x4f,
    inverseViewProjection: mat4x4f,
    size: vec4f,       // width and height of the picture in pixels, and of one pixel
    ray: vec4f,        // longest ray, thickness, roughness where reflections end, intensity
    lens: vec4f,       // focal length in pixels, last mip of the cube, brightness of the cube, 1 with a cube
    ambient: vec4f,
    hemisphereSky: vec4f,
    hemisphereGround: vec4f,
    fog: vec4f,        // 0 none, 1 linear, 2 exponential; near or density; far
    unused: vec4f,
}
@group(0) @binding(0) var<uniform> params: Params;
fn normalOf(packed: vec4f) -> vec3f {
    let e = packed.rg * 2.0 - 1.0;
    let z = 1.0 - abs(e.x) - abs(e.y);
    let fold = max(-z, 0.0);
    return normalize(vec3f(e.x - select(-fold, fold, e.x >= 0.0), e.y - select(-fold, fold, e.y >= 0.0), z));
}
/** Distance from the camera plane of a stored depth. */
fn distanceOf(depth: f32) -> f32 {
    return 1.0 / (params.inverseViewProjection[2].w * (depth * 2.0 - 1.0) + params.inverseViewProjection[3].w);
}
fn clipOf(at: vec2f, depth: f32) -> vec4f {
    return vec4f(at.x * params.size.z * 2.0 - 1.0, 1.0 - at.y * params.size.w * 2.0, depth * 2.0 - 1.0, 1.0);
}
/** Direction from the camera through a pixel. */
fn viewRay(clip: vec4f) -> vec3f {
    let near = params.inverseViewProjection * vec4f(clip.xy, -1.0, 1.0);
    let far = params.inverseViewProjection * vec4f(clip.xy, 1.0, 1.0);
    return normalize(far.xyz / far.w - near.xyz / near.w);
}
`;

/** First level: the nearest of two by two pixels. A cell past the edge of the picture is as far as the sky. */
export const REFLECTION_DEPTH_FIRST_WGSL_3D = /* wgsl */ `
@group(0) @binding(0) var depthTexture: texture_depth_2d;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) f32 {
    let at = vec2i(input.position.xy) * 2;
    let size = vec2i(textureDimensions(depthTexture));
    if (at.x >= size.x || at.y >= size.y) { return 1.0; }
    let to = min(at + 1, size - 1);
    return min(min(textureLoad(depthTexture, at, 0), textureLoad(depthTexture, vec2i(to.x, at.y), 0)),
        min(textureLoad(depthTexture, vec2i(at.x, to.y), 0), textureLoad(depthTexture, to, 0)));
}`;
export const REFLECTION_DEPTH_NEXT_WGSL_3D = /* wgsl */ `
@group(0) @binding(0) var finer: texture_2d<f32>;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) f32 {
    let at = vec2i(input.position.xy) * 2;
    return min(min(textureLoad(finer, at, 0).r, textureLoad(finer, at + vec2i(1, 0), 0).r),
        min(textureLoad(finer, at + vec2i(0, 1), 0).r, textureLoad(finer, at + vec2i(1, 1), 0).r));
}`;
/** Half the size at a time, over a wide enough foot that enlarging a small level shows no blocks. */
export const REFLECTION_COLOR_WGSL_3D = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
fn tap(uv: vec2f) -> vec3f { return min(textureSampleLevel(source, linearSampler, uv, 0.0).rgb, vec3f(64.0)); }
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let o = 1.0 / vec2f(textureDimensions(source));
    let c = tap(input.uv) * 4.0 + tap(input.uv + o) + tap(input.uv - o) + tap(input.uv + vec2f(o.x, -o.y)) + tap(input.uv + vec2f(-o.x, o.y));
    return vec4f(c * 0.125, 1.0);
}`;

/**
 * Half size. rgb: the reflection times how sure it is; a: how sure, 0 where something hid the way, and -1 where the
 * ray left the picture with nothing in between, or was not looked for.
 */
export const REFLECTION_TRACE_WGSL_3D =
  PARAMS +
  /* wgsl */ `
@group(0) @binding(1) var depthTexture: texture_depth_2d;
@group(0) @binding(2) var depthLevels: texture_2d<f32>;
@group(0) @binding(3) var normalTexture: texture_2d<f32>;
@group(0) @binding(4) var sceneTexture: texture_2d<f32>;
@group(0) @binding(5) var blurredTexture: texture_2d<f32>;
@group(0) @binding(6) var linearSampler: sampler;
const LAST_LEVEL = ${DEPTH_LEVELS};
const STEPS = 72;
fn nearest(cell: vec2i, level: i32) -> f32 {
    if (level == 0) { return textureLoad(depthTexture, cell, 0); }
    return textureLoad(depthLevels, cell, level - 1).r;
}
fn sceneAt(uv: vec2f, radius: f32) -> vec3f {
    // Level 0 of the blurred scene is half the picture's size.
    let level = log2(max(radius, 0.5)) - 0.5;
    let blurred = textureSampleLevel(blurredTexture, linearSampler, uv, max(level, 0.0)).rgb;
    if (level >= 0.0) { return blurred; }
    return mix(blurred, min(textureSampleLevel(sceneTexture, linearSampler, uv, 0.0).rgb, vec3f(64.0)), min(-level, 1.0));
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let nothing = vec4f(0.0, 0.0, 0.0, -1.0);
    let size = params.size.xy;
    let pixel = min(vec2i(input.position.xy) * 2, vec2i(size) - 1);
    let depth = textureLoad(depthTexture, pixel, 0);
    let surface = textureLoad(normalTexture, pixel, 0);
    if (depth >= 1.0 || surface.a < 0.5 || surface.b >= params.ray.z) { return nothing; }
    let at = vec2f(pixel) + 0.5;
    let clip = clipOf(at, depth);
    let away = distanceOf(depth);
    let view = viewRay(clip);
    var normal = normalOf(surface);
    // A bumped normal may face away from the camera; bend it back until it does not.
    let facing = dot(normal, view);
    if (facing > -0.02) { normal = normalize(normal - view * (facing + 0.02)); }
    let ray = reflect(view, normal);
    // Clip positions add up along the ray, so its start stays exact however far the camera is from the origin.
    let start = clip * away + params.viewProjection * vec4f(normal * (away * 1.5 / params.lens.x), 0.0);
    let along = params.viewProjection * vec4f(ray, 0.0);
    var reach = params.ray.x;
    if (along.z + along.w < 0.0) { reach = min(reach, (start.z + start.w) * 0.98 / -(along.z + along.w)); }
    let end = start + along * reach;
    let head = vec3f((start.x / start.w * 0.5 + 0.5) * size.x, (0.5 - start.y / start.w * 0.5) * size.y, start.z / start.w * 0.5 + 0.5);
    let tail = vec3f((end.x / end.w * 0.5 + 0.5) * size.x, (0.5 - end.y / end.w * 0.5) * size.y, end.z / end.w * 0.5 + 0.5);
    let line = tail - head;
    let longest = max(abs(line.x), abs(line.y));
    if (longest < 0.5) { return nothing; }
    let step = 1.0 / select(line.xy, vec2f(1e-6), abs(line.xy) < vec2f(1e-6));
    let forward = vec2f(line.xy >= vec2f(0.0));
    // Where the ray leaves the picture.
    let edges = (forward * size - head.xy) * step;
    let last = min(min(edges.x, edges.y), 1.0);
    let nudge = 0.01 / longest;
    // The surface's own pixels are not its reflection.
    let first = (floor(head.xy * 0.5) * 2.0 + forward * 2.0 - head.xy) * step;
    var t = max(min(first.x, first.y), 0.0) + nudge;
    var level = 1;
    var behind = false;
    var hidden = false;
    var found = -1.0;
    var gap = 0.0;
    var spent = 0;
    // Distance of what hides the ray, where that began, and whether the way out of it was taken for the hit.
    var cover = 0.0;
    var left = 0.0;
    var guessed = false;
    for (; spent < STEPS && t < last; spent++) {
        let p = head + line * t;
        let cellSize = f32(1 << u32(level));
        let cell = floor(p.xy / cellSize);
        let near = nearest(vec2i(cell), level);
        let leave = ((cell + forward) * cellSize - head.xy) * step;
        let next = min(leave.x, leave.y) + nudge;
        if (p.z < near) {
            behind = false;
            let meets = select(2.0, (near - head.z) / line.z, line.z > 0.0);
            // The sky is not a thing to meet.
            if (meets < next && near < 1.0) {
                t = max(t, meets);
                if (level == 0) { found = t; gap = 0.0; break; }
                level--;
            } else {
                t = next;
                level = min(level + 1, LAST_LEVEL);
            }
        } else if (behind) {
            // Out of sight behind something, until the ray shows again. Where what hid it ends and a farther thing is
            // in front of the ray all the same, the ray met that thing in hiding: what shows of it is the best guess.
            let there = distanceOf(near);
            if (near < 1.0 && there - cover > params.ray.y + there * 0.015) { found = t; guessed = true; break; }
            cover = there;
            t = next;
            level = min(level + 1, 4);
        } else if (level > 0) {
            level--;
        } else {
            let there = distanceOf(near);
            gap = (distanceOf(p.z) - there) / (params.ray.y + there * 0.015);
            // What turns its back to the ray cannot be what the ray meets.
            let side = textureLoad(normalTexture, vec2i(cell), 0);
            if (gap < 1.0 && (side.a < 0.5 || dot(normalOf(side), ray) < 0.1)) { found = t; break; }
            behind = true;
            hidden = true;
            cover = there;
            left = t;
            t = next;
        }
    }
    if (found < 0.0) {
        // A ray that ran out of steps knows as little as one that was hidden.
        return vec4f(0.0, 0.0, 0.0, select(-1.0, 0.0, hidden || spent >= STEPS));
    }
    let hit = head + line * found;
    let uv = hit.xy * params.size.zw;
    var sure = 1.0 - smoothstep(0.5, 1.0, gap);
    if (guessed) { sure = 1.0 - smoothstep(0.25, 0.9, (found - left) * longest * params.size.w); }
    // Fade toward the edges of the picture, the end of the ray and the last of the steps.
    let border = min(uv, 1.0 - uv) * vec2f(size.x / size.y, 1.0);
    sure *= smoothstep(0.0, 0.12, border.x) * smoothstep(0.0, 0.12, border.y);
    let travelled = found * start.w / (end.w + found * (start.w - end.w)) * reach;
    sure *= 1.0 - smoothstep(0.7, 1.0, travelled / params.ray.x);
    sure *= 1.0 - smoothstep(0.75, 1.0, f32(spent) / f32(STEPS));
    sure *= 1.0 - smoothstep(params.ray.z * 0.7, params.ray.z, surface.b);
    // The camera sees one side of a thing; its other side would show the wrong picture.
    let struck = textureLoad(normalTexture, vec2i(hit.xy), 0);
    if (struck.a > 0.5) { sure *= 1.0 - smoothstep(0.0, 0.2, dot(normalOf(struck), ray)); }
    if (sure <= 0.0) { return vec4f(0.0); }
    let there = distanceOf(hit.z);
    let radius = surface.b * surface.b * travelled * params.lens.x / max(there, 0.01);
    return vec4f(sceneAt(uv, radius) * sure, sure);
}`;

/** Half size. Smooths each reflection with its neighbours on the same surface and softens the edge of what was hidden. */
export const REFLECTION_SMOOTH_WGSL_3D =
  PARAMS +
  /* wgsl */ `
@group(0) @binding(1) var traced: texture_2d<f32>;
@group(0) @binding(2) var normalTexture: texture_2d<f32>;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let at = vec2i(input.position.xy);
    let last = vec2i(textureDimensions(traced)) - 1;
    let whole = vec2i(params.size.xy) - 1;
    let surface = textureLoad(normalTexture, min(at * 2, whole), 0);
    if (surface.a < 0.5 || surface.b >= params.ray.z) { return vec4f(0.0); }
    let normal = normalOf(surface);
    let middle = textureLoad(traced, at, 0);
    let scale = params.size.y / 1080.0;
    // A mirror keeps its picture sharp; only the edge of what was hidden is spread for it.
    let keen = 1.0 / max(surface.b * 7.0 * scale, 0.35);
    var sum = vec4f(middle.rgb, max(middle.a, 0.0));
    var weight = 1.0;
    var open = select(0.0, 1.0, abs(middle.a) > 0.02);
    var total = 1.0;
    var around = vec4f(0.0);
    for (var i = 0; i < 12; i++) {
        let angle = f32(i) * 2.399963;
        let far = sqrt((f32(i) + 0.5) / 12.0) * 6.0 * scale;
        let there = clamp(at + vec2i(round(vec2f(cos(angle), sin(angle)) * far)), vec2i(0), last);
        let other = textureLoad(normalTexture, min(there * 2, whole), 0);
        let same = select(0.0, 1.0, other.a > 0.5) * pow(max(dot(normal, normalOf(other)), 0.0), 24.0);
        let found = textureLoad(traced, there, 0);
        let w = same * exp(-0.5 * far * far * keen * keen);
        let seen = vec4f(found.rgb, max(found.a, 0.0));
        around += seen * same;
        sum += seen * w;
        weight += w;
        open += select(0.0, 1.0, abs(found.a) > 0.02) * same;
        total += same;
    }
    let known = open / total;
    sum /= weight;
    // A narrow gap in a reflection takes what lies around it, or it would sparkle as the camera moves. Where the
    // reflection fades out on purpose, its surroundings are as faint, and nothing is added.
    if (middle.a >= 0.0) {
        let full = around / max(open, 1.0);
        sum += full * clamp(1.0 - sum.a / max(full.a, 0.0001), 0.0, 1.0) * smoothstep(0.15, 0.5, known);
    }
    return sum * smoothstep(0.1, 0.5, known);
}`;

/** Full size. Puts the reflection found in the place of the one the material drew. */
const resolve = (declared: string, taken: string): string =>
  PARAMS +
  /* wgsl */ `
@group(0) @binding(1) var sceneTexture: texture_2d<f32>;
@group(0) @binding(2) var depthTexture: texture_depth_2d;
@group(0) @binding(3) var normalTexture: texture_2d<f32>;
@group(0) @binding(4) var reflections: texture_2d<f32>;
@group(0) @binding(5) var environmentMap: texture_cube<f32>;
@group(0) @binding(6) var environmentSampler: sampler;
${declared}/** What the material took for its reflection. */
fn environmentAt(ray: vec3f, roughness: f32) -> vec3f {
    if (params.lens.w > 0.5) {
        return textureSampleLevel(environmentMap, environmentSampler, ray, roughness * params.lens.y).rgb * params.lens.z;
    }
    return params.ambient.rgb + mix(params.hemisphereGround.rgb, params.hemisphereSky.rgb, ray.y * 0.5 + 0.5);
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let pixel = vec2i(input.position.xy);
    let scene = textureLoad(sceneTexture, pixel, 0);
    let surface = textureLoad(normalTexture, pixel, 0);
    if (surface.a < 0.5 || surface.b >= params.ray.z) { return scene; }
    let depth = textureLoad(depthTexture, pixel, 0);
    let away = distanceOf(depth);
    let normal = normalOf(surface);
    // Of the four rays around this pixel, take those of the same surface.
    let whole = vec2i(params.size.xy) - 1;
    let last = vec2i(textureDimensions(reflections)) - 1;
    let base = pixel / 2;
    let part = vec2f(pixel & vec2i(1)) * 0.5;
    var found = vec4f(0.0);
    var weight = 0.0;
    for (var i = 0; i < 4; i++) {
        let corner = vec2i(i & 1, i >> 1);
        let there = min(base + corner, last);
        let full = min(there * 2, whole);
        let share = mix(1.0 - part, part, vec2f(corner));
        let other = textureLoad(normalTexture, full, 0);
        let gap = abs(distanceOf(textureLoad(depthTexture, full, 0)) - away) / away;
        let w = share.x * share.y * select(0.0, 1.0, other.a > 0.5) * pow(max(dot(normal, normalOf(other)), 0.0), 16.0) / (0.02 + gap) + 1e-5 * share.x * share.y;
        found += textureLoad(reflections, there, 0) * w;
        weight += w;
    }
    found = found / max(weight, 1e-8) * params.ray.w;
    if (found.a <= 0.0) { return scene; }
    let clip = clipOf(input.position.xy, depth);
    let view = viewRay(clip);
    let nv = max(-dot(normal, view), 0.0);
    let environment = ${taken};
    let metal = clamp(surface.a * 3.0 - 2.0, 0.0, 1.0);
    // The same estimate of the environment's share that the material uses.
    let r = surface.b * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
    let a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    let scaleBias = vec2f(-1.04, 1.04) * a004 + r.zw;
    // A metal shows little but its reflection, so its color is the scene's over the environment's.
    let tint = clamp((scene.rgb / max(environment, vec3f(1e-3)) - scaleBias.y) / max(scaleBias.x, 1e-3), vec3f(0.0), vec3f(1.0));
    let share = mix(vec3f(0.04), tint, metal) * scaleBias.x + scaleBias.y;
    var clear = 1.0;
    if (params.fog.x > 0.5) {
        let far = away / max(dot(view, viewRay(vec4f(0.0, 0.0, 0.0, 1.0))), 0.01);
        clear = 1.0 - smoothstep(params.fog.y, params.fog.z, far);
        if (params.fog.x > 1.5) { clear = exp(-params.fog.y * params.fog.y * far * far); }
    }
    // A material may take less of the environment than the scene has. Then there is less to take back, and what was
    // found is shown all the same.
    let rest = max(scene.rgb - environment * found.a * share * clear, vec3f(0.0));
    return vec4f(rest + found.rgb * share * clear, scene.a);
}`;
export const REFLECTION_RESOLVE_WGSL_3D = resolve('', 'environmentAt(reflect(view, normal), surface.b)');
/** The same in a scene with an indirect light, whose materials took their reflection from the probes around them. */
export const REFLECTION_RESOLVE_INDIRECT_WGSL_3D = resolve(
  FRAME_EXT_WGSL_3D.replace('@binding(9)', '@binding(7)') +
    /* wgsl */ `@group(0) @binding(8) var<storage, read> probeData: array<vec4f>;
@group(0) @binding(9) var reflectionProbes: texture_cube_array<f32>;
` +
    INDIRECT_LIGHT_WGSL_3D.declareColor +
    /* wgsl */ `
fn placeAt(clip: vec4f, normal: vec3f, ray: vec3f, roughness: f32) -> vec3f {
    let place = params.inverseViewProjection * clip;
    let position = place.xyz / place.w;
    let beyond = probeReflection(probesAround(position, normal), ray, environmentAt(ray, roughness));
    return probePictures(position, normal, ray, roughness, beyond);
}
`,
  'placeAt(clip, normal, reflect(view, normal), surface.b)'
);

export function writeReflectionParams3D(
  out: Float32Array,
  { frame, width, height, environment, scene }: PostContext3D,
  settings: ScreenReflections3D
): void {
  const m = FX_FRAME_3D.viewProjection;
  for (let i = 0; i < 16; i++) {
    out[i] = frame[m + i]!;
    out[16 + i] = frame[FX_FRAME_3D.inverseViewProjection + i]!;
  }
  out[32] = width;
  out[33] = height;
  out[34] = 1 / width;
  out[35] = 1 / height;
  // Far beyond what a depth image tells apart, and still a number once a matrix has multiplied it.
  out[36] = Math.min(settings.maxDistance, 1e9);
  out[37] = Math.min(settings.thickness, 1e9);
  out[38] = settings.maxRoughness;
  out[39] = settings.intensity;
  // The second row of the matrix is the camera's up axis times the focal length.
  out[40] = Math.hypot(frame[m + 1]!, frame[m + 5]!, frame[m + 9]!) * height * 0.5;
  out[41] = environment.lastMip;
  out[42] = environment.intensity;
  out[43] = scene.environment && !scene.environment.isDisposed ? 1 : 0;
  for (let c = 0; c < 3; c++) {
    out[44 + c] = environment.ambient[c]!;
    out[48 + c] = environment.hemisphereSky[c]!;
    out[52 + c] = environment.hemisphereGround[c]!;
    out[56 + c] = environment.fog[c]!;
  }
}

/** The settings a frame has, or undefined without reflections. */
function asked(value: ScreenReflections3D | undefined): ScreenReflections3D | undefined {
  if (value === undefined || value === null) return undefined;
  if (!(value instanceof ScreenReflections3D))
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'postProcess.reflections must come from createScreenReflections3D, or be undefined'
    );
  return value.enabled ? value : undefined;
}
const PICTURE: GPUTextureFormat = 'rgba16float';
const RESOLVE_BINDINGS: readonly FxBinding3D[] = [
  'uniform',
  'texture',
  'depth',
  'texture',
  'texture',
  'cube',
  'sampler'
];
/** Screen-space reflections as a step of the chain. */
export function makeScreenReflections3D(): PostEffect3D {
  const depthFirst = new FxPass3D('depth', 'reflect-depth', REFLECTION_DEPTH_FIRST_WGSL_3D, ['depth'], 'r32float'),
    depthNext = new FxPass3D('depth-next', 'reflect-depth', REFLECTION_DEPTH_NEXT_WGSL_3D, ['load'], 'r32float'),
    blur = new FxPass3D('blur', 'reflect-blur', REFLECTION_COLOR_WGSL_3D, ['texture', 'sampler'], PICTURE),
    trace = new FxPass3D(
      'trace',
      'reflect-trace',
      REFLECTION_TRACE_WGSL_3D,
      ['uniform', 'depth', 'load', 'texture', 'texture', 'texture', 'sampler'],
      PICTURE
    ),
    smooth = new FxPass3D(
      'smooth',
      'reflect-smooth',
      REFLECTION_SMOOTH_WGSL_3D,
      ['uniform', 'texture', 'texture'],
      PICTURE
    ),
    resolve = new FxPass3D('resolve', 'reflect', REFLECTION_RESOLVE_WGSL_3D, RESOLVE_BINDINGS, PICTURE),
    resolveIndirect = new FxPass3D(
      'resolve-indirect',
      'reflect',
      REFLECTION_RESOLVE_INDIRECT_WGSL_3D,
      [...RESOLVE_BINDINGS, 'uniform', 'storage', 'cubes'],
      PICTURE
    );
  const passes = [depthFirst, depthNext, blur, trace, smooth, resolve, resolveIndirect],
    depthGroups = Array.from({ length: DEPTH_LEVELS }, (_, i) => 'depth' + i),
    blurGroups = Array.from({ length: COLOR_LEVELS }, (_, i) => 'blur' + i),
    params = new Float32Array(REFLECTION_PARAMS_FLOATS_3D),
    list: PostResource3D[] = [];
  let sampler: GPUSampler | undefined, probes: GPUBufferBinding | undefined;
  return {
    key: 'reflections',
    stage: 'scene',
    // Ahead of the application's passes, so that its fog lies over what is reflected.
    order: -1,
    active: settings => asked(settings.reflections) !== undefined,
    // A parallel view has no distance to walk by. The camera's own matrix may still be that of the last frame.
    fits: ({ customProjection: p, projectionKind }) =>
      p ? p[3] !== 0 || p[7] !== 0 || p[11] !== 0 : projectionKind === 'perspective',
    needs: () => POST_NEEDS_3D.depth | POST_NEEDS_3D.normal,
    warm(maker) {
      for (const pass of passes) if (pass !== resolveIndirect || maker.indirect) pass.warm(maker);
    },
    record(c) {
      const settings = asked(c.settings.reflections);
      if (!settings) return;
      const { width, height } = c;
      writeReflectionParams3D(params, c, settings);
      const uniform = c.uniform('params', params);
      sampler ??= c.device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
      const halfWidth = Math.ceil(width / 2),
        halfHeight = Math.ceil(height / 2);
      // Every level is exactly half of the one before, so a cell is found by shifting a pixel's place.
      const unit = 1 << (DEPTH_LEVELS - 1),
        depthWidth = Math.ceil(halfWidth / unit) * unit,
        depthHeight = Math.ceil(halfHeight / unit) * unit,
        depths = c.pyramid('depths', depthWidth, depthHeight, 'r32float', DEPTH_LEVELS);
      list.length = 1;
      list[0] = c.depth;
      depthFirst.draw(c, depths.mips[0]!, depthWidth, depthHeight, list);
      for (let i = 1; i < DEPTH_LEVELS; i++) {
        list[0] = depths.mips[i - 1]!;
        depthNext.draw(c, depths.mips[i]!, depthWidth >> i, depthHeight >> i, list, depthGroups[i]);
      }
      let levels = 1;
      while (levels < COLOR_LEVELS && Math.min(halfWidth, halfHeight) >> levels >= 2) levels++;
      const colors = c.pyramid('colors', halfWidth, halfHeight, PICTURE, levels);
      list.length = 2;
      list[1] = sampler;
      for (let i = 0; i < levels; i++) {
        list[0] = i === 0 ? c.color : colors.mips[i - 1]!;
        blur.draw(c, colors.mips[i]!, Math.max(halfWidth >> i, 1), Math.max(halfHeight >> i, 1), list, blurGroups[i]);
      }
      const traced = c.scratch('traced', halfWidth, halfHeight, PICTURE);
      list.length = 7;
      list[0] = uniform;
      list[1] = c.depth;
      list[2] = depths.view;
      list[3] = c.normal;
      list[4] = c.color;
      list[5] = colors.view;
      list[6] = sampler;
      trace.draw(c, traced, halfWidth, halfHeight, list);
      const smoothed = c.scratch('smoothed', halfWidth, halfHeight, PICTURE);
      list.length = 3;
      list[1] = traced;
      list[2] = c.normal;
      smooth.draw(c, smoothed, halfWidth, halfHeight, list);
      list.length = 7;
      list[1] = c.color;
      list[2] = c.depth;
      list[3] = c.normal;
      list[4] = smoothed;
      list[5] = c.environment.cube;
      list[6] = c.environment.sampler;
      const { probeData, probePictures } = c.environment;
      if (probeData && probePictures) {
        list.length = 10;
        list[7] = c.frameBuffer;
        list[8] = probes?.buffer === probeData ? probes : (probes = { buffer: probeData });
        list[9] = probePictures;
        resolveIndirect.draw(c, c.write(), width, height, list);
      } else resolve.draw(c, c.write(), width, height, list);
      list.length = 0;
    },
    forgetDevice() {
      for (const pass of passes) pass.forget();
      sampler = probes = undefined;
    },
    dispose() {}
  };
}
