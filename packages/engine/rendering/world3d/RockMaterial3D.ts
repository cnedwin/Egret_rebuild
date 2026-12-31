// SPDX-License-Identifier: Apache-2.0
import { World3DError } from './core3D.js';
import { createCustomShader3D, createStandardMaterial3D } from './Material3D.js';
import type { Material3D, StandardMaterialOptions3D } from './Material3D.js';
import type { RockKind3D } from './RockGeometry3D.js';

/** A UV-free mineral surface over linear vertex and instance colours. Optional maps still need their own UVs. */
export interface RockMaterialOptions3D extends StandardMaterialOptions3D {
  /** Mineral profile, default granite. */
  readonly kind?: RockKind3D;
  /** Unsigned 32-bit pattern seed. */
  readonly seed?: number;
  /** Pattern density per object unit, from 0.0001 to 1000. Default 1. */
  readonly scale?: number;
  /** Colour variation from 0 to 1, default 0.8. */
  readonly strength?: number;
  /** Relief from 0 to 1, default 0.55. */
  readonly bump?: number;
  /** Moss coverage on upward faces from 0 to 1. Off by default. */
  readonly moss?: number;
  /** World Y at the water line. Omit for a dry surface. */
  readonly waterLevel?: number;
  /** Height of the damp margin in world units, from 0.0001 to 1000000. Default 0.22. */
  readonly wetBand?: number;
}

// Roughness, sediment bands, fissures, mineral grains and warmth. All profiles share one shader key.
const ROCKS: Record<RockKind3D, readonly [number, number, number, number, number]> = {
  basalt: [0.81, 0.12, 1, 0.42, -0.045],
  sandstone: [0.86, 1, 0.56, 0.62, 0.11],
  cobble: [0.56, 0.16, 0.24, 0.32, 0.02],
  granite: [0.74, 0.07, 0.61, 1, 0]
};

// Interpolate eight lattice values and their analytic gradient together. Integer hashing keeps the two
// languages in step without a sampler, UV seams or four more noise evaluations for a finite difference.
const glsl = /* glsl */ `
vec3 rockTint = vec3(1.0);
vec4 rockHash(highp uvec4 p) {
  p ^= p >> uvec4(16u);
  p *= 0x7feb352du;
  p ^= p >> uvec4(15u);
  p *= 0x846ca68bu;
  return vec4(p >> uvec4(8u)) * (1.0 / 16777216.0);
}
vec4 rockNoise(vec3 p) {
  highp uvec3 i = uvec3(ivec3(floor(p)));
  vec3 t = fract(p), f = t * t * (3.0 - 2.0 * t);
  highp uvec4 q = uvec4(i.x + i.y * 65537u + i.z * 122949829u) + uvec4(0u, 1u, 65537u, 65538u);
  vec4 a = rockHash(q), b = rockHash(q + 122949829u), v = mix(a, b, f.z);
  vec2 rows = mix(v.xz, v.yw, f.x), dz = mix(b.xz - a.xz, b.yw - a.yw, f.x);
  vec3 g = vec3(mix(v.y - v.x, v.w - v.z, f.y), rows.y - rows.x, mix(dz.x, dz.y, f.y));
  return vec4(g * (6.0 * t * (1.0 - t)), mix(rows.x, rows.y, f.y));
}
vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
  return vec4(color.rgb * rockTint, color.a);
}
`;
const wgsl = /* wgsl */ `
var<private> rockTint: vec3f = vec3f(1.0);
fn rockHash(value: vec4u) -> vec4f {
  var p = value;
  p ^= p >> vec4u(16u);
  p *= 0x7feb352du;
  p ^= p >> vec4u(15u);
  p *= 0x846ca68bu;
  return vec4f(p >> vec4u(8u)) * (1.0 / 16777216.0);
}
fn rockNoise(p: vec3f) -> vec4f {
  let i = vec3u(vec3i(floor(p)));
  let t = fract(p);
  let f = t * t * (vec3f(3.0) - 2.0 * t);
  let q = vec4u(i.x + i.y * 65537u + i.z * 122949829u) + vec4u(0u, 1u, 65537u, 65538u);
  let a = rockHash(q);
  let b = rockHash(q + vec4u(122949829u));
  let v = mix(a, b, f.z);
  let rows = mix(v.xz, v.yw, f.x);
  let dz = mix(b.xz - a.xz, b.yw - a.yw, f.x);
  let g = vec3f(mix(v.y - v.x, v.w - v.z, f.y), rows.y - rows.x, mix(dz.x, dz.y, f.y));
  return vec4f(g * (6.0 * t * (vec3f(1.0) - t)), mix(rows.x, rows.y, f.y));
}
fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
  return vec4f(color.rgb * rockTint, color.a);
}
`;

// The normal hook runs before lighting. Save the same sample for the colour hook without resampling.
// Use the renderer's precomputed derivatives even when the draw is instanced or axis scales differ.
function normalShader(webgpu: boolean): string {
  const u = webgpu ? 'material.custom' : 'uCustom',
    v = webgpu ? 'vec3f' : 'vec3',
    f = webgpu ? 'let' : 'float',
    v3 = webgpu ? 'let' : 'vec3',
    v4 = webgpu ? 'let' : 'vec4';
  const signature = webgpu
    ? 'fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec4f'
    : 'vec4 customNormal(vec3 normal, vec3 worldPosition, vec2 uv)';
  return `${signature} {
  ${v4} detail = ${u}[0];
  ${v4} shore = ${u}[1];
  ${v3} phase = ${u}[2].xyz;
  ${v4} mineral = ${u}[3];
  ${v3} p = objectPosition * detail.x + phase;
  ${f} footprint = max(length(objectAcross), length(objectDown)) * detail.x;
  ${f} broad = 1.0 - smoothstep(0.12, 0.42, footprint);
  ${f} middle = 1.0 - smoothstep(0.028, 0.095, footprint);
  ${f} closeUp = 1.0 - smoothstep(0.006, 0.018, footprint);
  ${v4} body = rockNoise(p * 1.87);
  ${webgpu ? 'var speck = vec4f' : 'vec4 speck = vec4'}(0.0, 0.0, 0.0, 0.5);
  ${webgpu ? 'var dust = vec4f' : 'vec4 dust = vec4'}(0.0, 0.0, 0.0, 0.5);
  if (middle > 0.0) { speck = rockNoise(p * 8.31); }
  if (closeUp > 0.0) { dust = rockNoise(p * 48.7); }
  ${f} vein = (body.w - 0.48) + (speck.w - 0.5) * 0.22 * middle;
  ${f} span = 0.034 + 0.9 * footprint;
  ${f} fissure = mineral.y * middle * (1.0 - smoothstep(0.003, span, abs(vein))) * (0.034 / span);
  ${f} bedPhase = dot(p, ${v}(4.0, 37.0, 6.0)) + body.w * 6.5 + 1.4 * speck.w * middle;
  ${f} beds = mineral.x * (1.0 - smoothstep(0.021, 0.055, footprint));
  ${f} grit = (dust.w - 0.5) * closeUp * mineral.z;
  ${f} streak = (body.w - 0.5) * broad;
  ${f} spots = (speck.w - 0.5) * middle;
  ${f} grain = 1.0 + streak * 0.55 + spots * 0.41 + grit * 0.94 + sin(bedPhase) * beds * (0.085 + 0.11 * body.w);
  ${f} warmth = mineral.w + streak * 0.2 - spots * 0.15;
  ${v3} stone = ${v}(1.0 + warmth, 1.0, 1.0 - warmth) * max(0.2, grain) * (1.0 - 0.71 * fissure);
  ${f} wet = shore.y * (1.0 - smoothstep(-0.12, 1.0, (worldPosition.y - shore.x) / shore.z + spots * 0.31));
  ${f} moss = detail.w * smoothstep(0.04, 0.88, normal.y) * smoothstep(-0.18, 0.16, streak + spots * 0.53 + grit * 0.2);
  rockTint = mix(${v}(1.0), stone, detail.y) * mix(${v}(1.0), ${v}(0.47, 1.13, 0.26), moss * (1.0 - wet * 0.88));
  rockTint *= mix(${v}(1.0), ${v}(0.49, 0.54, 0.59), wet);
  ${v3} slope = body.xyz * (0.16 * broad + 1.75 * fissure * (vein / span))
    + speck.xyz * (0.21 * middle) + dust.xyz * (0.48 * closeUp * mineral.z)
    + ${v}(0.018, 0.112, 0.026) * (cos(bedPhase) * beds);
  ${v3} microNormal = normal - objectSlopeToWorld(slope, normal) * (detail.z * (1.0 - wet * 0.67));
  return ${webgpu ? 'vec4f' : 'vec4'}(microNormal, mix(1.0, 0.34, wet));
}`;
}

const glslNormal = /* @__PURE__ */ normalShader(false);
const wgslNormal = /* @__PURE__ */ normalShader(true);

function checked(value: number, name: string, low = 0, high = 1): number {
  if (!Number.isFinite(value) || value < low || value > high || !Number.isFinite(Math.fround(value)))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock ' + name);
  return value;
}

/** Create one standard material to share across several prototypes. No textures or geometry are allocated. */
export function createRockMaterial3D(options: RockMaterialOptions3D = {}): Material3D {
  if (options === null || typeof options !== 'object' || Array.isArray(options))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock material');
  const {
    kind = 'granite',
    seed = 0,
    scale = 1,
    strength = 0.8,
    bump = 0.55,
    moss = 0,
    waterLevel,
    wetBand = 0.22
  } = options;
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(ROCKS, kind))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock kind');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock seed');
  const [baseRoughness, beds, cracks, grains, warmth] = ROCKS[kind];
  const { roughness = baseRoughness, metallic = 0 } = options;
  checked(scale, 'scale', 0.0001, 1000);
  checked(strength, 'strength');
  checked(bump, 'bump');
  checked(moss, 'moss');
  checked(wetBand, 'wetBand', 0.0001, 1000000);
  if (waterLevel !== undefined) checked(waterLevel, 'waterLevel', -Infinity, Infinity);
  checked(roughness, 'roughness');
  checked(metallic, 'metallic');
  let state = seed;
  function phase(): number {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 4294967296) * 27;
  }
  const material = createStandardMaterial3D({ vertexColors: true, ...options, roughness, metallic });
  material.shader = createCustomShader3D({
    key: 'rock-object',
    objectSpace: true,
    normalRoughness: true,
    glsl,
    wgsl,
    glslNormal,
    wgslNormal,
    uniforms: [
      scale,
      strength,
      bump,
      moss,
      waterLevel ?? 0,
      waterLevel === undefined ? 0 : 1,
      wetBand,
      0,
      phase(),
      phase(),
      phase(),
      0,
      beds,
      cracks,
      grains,
      warmth
    ]
  });
  return material;
}
