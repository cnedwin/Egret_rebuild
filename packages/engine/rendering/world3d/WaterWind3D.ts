// SPDX-License-Identifier: Apache-2.0
// Directional short waves use a fixed basis in world space. Only their weights
// change as the wind turns. Swell phases belong to Water3D and never rotate.
import { World3DError, requireFinite3D } from './core3D.js';
import type { WaterOptions3D } from './Water3D.js';

export type WaterPreset3D = 'creek' | 'river' | 'lake' | 'coast' | 'ocean';

/** Starting points in metres. Spread into createWater3D or supply the look to createRiver3D. */
export function waterPreset3D(kind: WaterPreset3D): WaterOptions3D {
  switch (kind) {
    case 'creek':
      return {
        width: 5,
        depth: 36,
        segmentsX: 16,
        segmentsZ: 96,
        amplitude: 0.022,
        wavelength: 1.8,
        color: 0x4c9383,
        depthFade: 1.1,
        foamWidth: 0.18,
        reflectionSize: 0,
        roughness: 0.28
      };
    case 'river':
      return {
        width: 40,
        depth: 512,
        segmentsX: 80,
        segmentsZ: 512,
        amplitude: 0.055,
        wavelength: 2.8,
        color: 0x378381,
        depthFade: 2.5,
        foamWidth: 0.3,
        reflectionSize: 256,
        reflectionMask: true
      };
    case 'lake':
      return {
        width: 140,
        depth: 140,
        segmentsX: 96,
        segmentsZ: 96,
        amplitude: 0.055,
        wavelength: 10,
        color: 0x2b717b,
        rippleStrength: 0.045,
        roughness: 0.13,
        reflectionSize: 512
      };
    case 'coast':
      return {
        width: 100,
        depth: 160,
        segmentsX: 128,
        segmentsZ: 160,
        amplitude: 0.22,
        wavelength: 11,
        color: 0x157583,
        windDirection: [1, 0],
        reflectionMask: true,
        reflectionBlur: true,
        reflectionSize: 256
      };
    case 'ocean':
      return {
        width: 360,
        depth: 360,
        segmentsX: 192,
        segmentsZ: 192,
        amplitude: 0.48,
        wavelength: 32,
        color: 0x164966,
        deepColor: 0x082642,
        windDirection: [1, 0],
        rippleLength: 1.25,
        rippleStrength: 0.21,
        clarity: 0,
        foamWidth: 0,
        caustics: 0,
        roughness: 0.19,
        reflectionSize: 0
      };
    default:
      throw new World3DError('WORLD3D_INPUT_INVALID', 'water preset');
  }
}

export function windAngle(direction: readonly [number, number]): number {
  const x = requireFinite3D(direction[0], 'wind x'),
    z = requireFinite3D(direction[1], 'wind z');
  if (Math.hypot(x, z) < 1e-6) throw new World3DError('WORLD3D_INPUT_INVALID', 'wind direction');
  return Math.atan2(z, x);
}

// Only the opt-in wind program changes slots 9 and 13. The old WAT1
// shader and uniform layout remain unchanged.
export const GLSL_WIND = /* glsl */ `
vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv) {
    vec2 slope;
    waterWaves(worldPosition.xz, slope);
    vec4 a = uCustom[0], b = uCustom[1], c = uCustom[2];
    vec2 wind = vec2(c.y, uCustom[3].y);
    float footprint = length(fwidth(worldPosition.xz));
    float fade = b.w / (1.0 + distance(uCameraPosition.xyz, worldPosition) * 0.012);
    for (int i = 0; i < 8; ++i) {
        float angle = float(i) * 0.78539816;
        vec2 d = vec2(cos(angle), sin(angle));
        float w = max(0.0, dot(wind, d));
        float lengthM = c.x * (1.0 + float((i * 5) % 8) * 0.37);
        float k = 6.2831853 / lengthM;
        float phase = k * dot(d, worldPosition.xz) - sqrt(9.81 * k) * a.w * a.x + float(i) * 1.7;
        slope += d * (w*w*w*w * fade * (1.0 - smoothstep(0.25, 0.5, footprint / lengthM)) * cos(phase));
    }
    return vec3(-slope.x, 1.0, -slope.y);
}
`;

export const WGSL_WIND = /* wgsl */ `
fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f {
    var slope = waterWaves(worldPosition.xz).slope;
    let a = material.custom[0];
    let b = material.custom[1];
    let c = material.custom[2];
    let wind = vec2f(c.y, material.custom[3].y);
    let footprint = length(fwidth(worldPosition.xz));
    let fade = b.w / (1.0 + distance(frame.cameraPosition.xyz, worldPosition) * 0.012);
    for (var i = 0; i < 8; i++) {
        let angle = f32(i) * 0.78539816;
        let d = vec2f(cos(angle), sin(angle));
        let w = max(0.0, dot(wind, d));
        let lengthM = c.x * (1.0 + f32((i * 5) % 8) * 0.37);
        let k = 6.2831853 / lengthM;
        let phase = k * dot(d, worldPosition.xz) - sqrt(9.81 * k) * a.w * a.x + f32(i) * 1.7;
        slope += d * (w*w*w*w * fade * (1.0 - smoothstep(0.25, 0.5, footprint / lengthM)) * cos(phase));
    }
    return vec3f(-slope.x, 1.0, -slope.y);
}
`;
