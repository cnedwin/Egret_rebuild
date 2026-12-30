// SPDX-License-Identifier: Apache-2.0
// A stationary water surface with a direction field in world metres per second.
// Each advected pattern has zero weight and zero weight derivative on reset.
import { createCustomShader3D, type Material3D } from './Material3D.js';
import type { Texture3D } from './Texture3D.js';
import { World3DError } from './core3D.js';
import { createWaterMaterial3D } from './Water3D.js';
import type { RiverOptions3D } from './River3D.js';

const GLSL_NORMAL = /* glsl */ `
vec2 riverSlope(vec2 p) {
    vec3 t = cos(vec3(dot(p, vec2(0.8, 0.6)), dot(p, vec2(-0.4, 1.3)), dot(p, vec2(1.7, -0.5))));
    return vec2(0.8, 0.6) * t.x + vec2(-0.2, 0.65) * t.y + vec2(0.51, -0.15) * t.z;
}
vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv) {
    vec4 water = uCustom[0];
    vec2 velocity = (texture(customTexture0, uv).rg * 255.0 - 128.0) * water.y;
    float p = water.x, q = fract(p + 0.5);
    vec2 a = riverSlope((worldPosition.xz - velocity * (2.0 * p - 1.0)) * water.w);
    vec2 b = riverSlope((worldPosition.xz - velocity * (2.0 * q - 1.0)) * water.w);
    float fade = water.z / (1.0 + 0.03 * distance(worldPosition, uCameraPosition.xyz));
    vec2 slope = mix(a, b, 0.5 + 0.5 * cos(6.2831853 * p)) * fade;
    return vec3(-slope.x, 1.0, -slope.y);
}
`;
const WGSL_NORMAL = /* wgsl */ `
fn riverSlope(p: vec2f) -> vec2f {
    let t = cos(vec3f(dot(p, vec2f(0.8, 0.6)), dot(p, vec2f(-0.4, 1.3)), dot(p, vec2f(1.7, -0.5))));
    return vec2f(0.8, 0.6) * t.x + vec2f(-0.2, 0.65) * t.y + vec2f(0.51, -0.15) * t.z;
}
fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f {
    let water = material.custom[0];
    let velocity = (textureSampleLevel(customTexture0, customTextureSampler, uv, 0.0).rg * 255.0 - vec2f(128.0)) * water.y;
    let p = water.x;
    let q = fract(p + 0.5);
    let a = riverSlope((worldPosition.xz - velocity * (2.0 * p - 1.0)) * water.w);
    let b = riverSlope((worldPosition.xz - velocity * (2.0 * q - 1.0)) * water.w);
    let fade = water.z / (1.0 + 0.03 * distance(worldPosition, frame.cameraPosition.xyz));
    let slope = mix(a, b, 0.5 + 0.5 * cos(6.2831853 * p)) * fade;
    return vec3f(-slope.x, 1.0, -slope.y);
}
`;

// The shoreline comes from water depth at the bed, independent of the view
// ray and the camera's proximity to a pier. Alpha controls transmission.
const GLSL_FRAGMENT = /* glsl */ `
vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    vec2 shore = texture(customTexture0, uv).ba;
    float t = uCustom[0].x * 6.2831853;
    float foam = shore.y * (0.75 + 0.25 * sin(worldPosition.x * 7.3 + t) * sin(worldPosition.z * 4.9 - t));
    vec3 lit = color.rgb * (0.82 + 0.35 * shore.x);
    return vec4(mix(lit, vec3(0.92), foam), 1.0 - foam);
}
`;
const WGSL_FRAGMENT = /* wgsl */ `
fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
    let shore = textureSampleLevel(customTexture0, customTextureSampler, uv, 0.0).ba;
    let t = material.custom[0].x * 6.2831853;
    let foam = shore.y * (0.75 + 0.25 * sin(worldPosition.x * 7.3 + t) * sin(worldPosition.z * 4.9 - t));
    let lit = color.rgb * (0.82 + 0.35 * shore.x);
    return vec4f(mix(lit, vec3f(0.92), foam), 1.0 - foam);
}
`;

export function riverMaterial3D(options: RiverOptions3D['water'], field: Texture3D, scale: number): Material3D {
  const water = createWaterMaterial3D(options);
  const ripple = options?.rippleStrength ?? 0.12,
    k = (2 * Math.PI) / (options?.rippleLength ?? 0.9);
  if (!Number.isFinite(Math.fround(k)) || !Number.isFinite(Math.fround(ripple)))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'river ripples');
  if (!options?.refractionDepthTest) water.softness = 0;
  water.shader = createCustomShader3D({
    key: 'world3d-river',
    glslNormal: GLSL_NORMAL,
    wgslNormal: WGSL_NORMAL,
    glsl: GLSL_FRAGMENT,
    wgsl: WGSL_FRAGMENT,
    textures: [field],
    uniforms: [0, scale / 127, ripple, k]
  });
  return water;
}
