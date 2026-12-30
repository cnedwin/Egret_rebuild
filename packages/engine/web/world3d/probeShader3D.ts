// SPDX-License-Identifier: Apache-2.0
// Light probes and reflection probes in WGSL, as LightProbes3D.ts and ReflectionProbe3D.ts work them out on the CPU:
// change both together. It reads `probeData` (the two tables, then six vec4f a probe), `reflectionProbes`,
// `frameExt.skyIrradiance` and the first of `frameExt.probeGrid`.
import type { IndirectLight3D } from '../../rendering/world3d/IndirectLight3D.js';
import {
  BORROWED_TRUST_3D,
  LEAST_SHARE_3D,
  LEAST_BOUNCE_3D,
  LEAST_TRUST_3D,
  LIGHT_PROBES3D_LIMITS,
  REACH_BELOW,
  REACH_STEPS
} from '../../rendering/world3d/LightProbes3D.js';
import { defineShaderExtension3D, type ShaderExtension3D } from '../../rendering/world3d/MaterialExtension3D.js';
import { REFLECTION_PROBES3D_LIMITS, REFLECTION_PROBE_FLOATS_3D } from '../../rendering/world3d/ReflectionProbe3D.js';
import { SKY_LIGHT_TERMS_3D } from '../../rendering/world3d/SkyLight3D.js';

/** Numbers in `probeData` before the reflection probes' table, and before the first probe's record. */
export const REFLECTION_TABLE_START_3D = LIGHT_PROBES3D_LIMITS.maxVolumes * 16;
export const PROBE_RECORDS_START_3D =
  REFLECTION_TABLE_START_3D + REFLECTION_PROBES3D_LIMITS.maxProbes * REFLECTION_PROBE_FLOATS_3D;

const number = (value: number): string => (Number.isInteger(value) ? value + '.0' : String(value));

/** Functions and what the fragment at hand found, for the module scope of a color shader. */
const DECLARE = /* wgsl */ `
struct ProbeLight {
    inside: f32,   // how much of the volumes counts here
    sky: vec4f,    // share of the sky seen, as a mean and a slope
    red: vec4f,    // light that surfaces send back, the same way
    green: vec4f,
    blue: vec4f,
}
var<private> probeHere: ProbeLight;

/** Blends the probes around a place, leaving out those behind a wall. */
fn probesAround(position: vec3f, normal: vec3f) -> ProbeLight {
    var found: ProbeLight;
    var left = 1.0;
    let volumes = u32(frameExt.probeGrid[0].x);
    for (var v = 0u; v < volumes; v++) {
        let origin = probeData[v * 4u];
        let scale = probeData[v * 4u + 1u];
        let counts = probeData[v * 4u + 2u];
        let turn = probeData[v * 4u + 3u];
        let away = position - origin.xyz;
        let place = vec3f(turn.x * away.x - turn.y * away.z, away.y, turn.y * away.x + turn.x * away.z);
        let last = counts.xyz - 1.0;
        let border = min(place, last / scale.xyz - place);
        let share = clamp(min(border.x, min(border.y, border.z)) / scale.w, 0.0, 1.0) * counts.w * left;
        if (share <= 0.0) { continue; }
        let facing = vec3f(turn.x * normal.x - turn.y * normal.z, normal.y, turn.y * normal.x + turn.x * normal.z);
        // The probes are looked for a step off the surface, so that a wall does not cut off the ones in front of it.
        let stepped = place + facing * turn.z;
        let cell = clamp(stepped * scale.xyz, vec3f(0.0), last);
        let base = min(floor(cell), last - 1.0);
        let part = cell - base;
        var sky = vec4f(0.0);
        var red = vec4f(0.0);
        var green = vec4f(0.0);
        var blue = vec4f(0.0);
        var total = 0.0;
        var records: array<u32, 8>;
        var weights: array<f32, 8>;
        for (var near = 0u; near < 8u; near++) {
            let corner = vec3f(f32(near & 1u), f32((near >> 1u) & 1u), f32(near >> 2u));
            let index = base + corner;
            let at = u32(origin.w) + u32((index.z * counts.y + index.y) * counts.x + index.x);
            let record = ${PROBE_RECORDS_START_3D / 4}u + at * 6u;
            // Seen from the probe, the place lies in the cell across from the probe's own corner.
            let cell8 = 7u - near;
            let reach = probeData[record + 4u + (cell8 >> 2u)][cell8 & 3u];
            let packed = u32(max(reach, 0.0));
            let sides = vec3f(f32(packed & 255u), f32((packed >> 8u) & 255u), f32((packed >> 16u) & 255u));
            let shares = mix(1.0 - part, part, corner);
            let past = max((1.0 - shares - sides / ${number(REACH_STEPS)} + ${number(REACH_BELOW)}) / turn.w, vec3f(0.0));
            let open = 1.0 - smoothstep(vec3f(0.0), vec3f(1.0), past);
            let clear = open.x * open.y * open.z;
            let hidden = 1.0 / (1.0 + dot(past, past));
            let back = index / scale.xyz - place;
            let toward = dot(back, facing) / max(length(back), turn.z) * 0.5 + 0.5;
            let least = ${number(LEAST_TRUST_3D)} * hidden * hidden * hidden * hidden;
            let trust = select(max(clear * clear * clear * (toward * toward + 0.05), least), ${number(BORROWED_TRUST_3D)}, reach < 0.0);
            let weight = shares.x * shares.y * shares.z * trust;
            total += weight;
            records[near] = record;
            weights[near] = weight;
        }
        if (total <= 0.0) { continue; }
        // About half of the probes lie behind the surface: their light is not even read. What the others lose keeps
        // the light without a step where one comes to count.
        var kept = 0.0;
        for (var near = 0u; near < 8u; near++) {
            let weight = weights[near] - total * ${number(LEAST_SHARE_3D)};
            if (weight <= 0.0) { continue; }
            let record = records[near];
            kept += weight;
            sky += probeData[record] * weight;
            red += probeData[record + 1u] * weight;
            green += probeData[record + 2u] * weight;
            blue += probeData[record + 3u] * weight;
        }
        let scaled = share / kept;
        found.sky += sky * scaled;
        found.red += red * scaled;
        found.green += green * scaled;
        found.blue += blue * scaled;
        found.inside += share;
        left -= share;
        if (left < 0.001) { break; }
    }
    if (found.inside > 0.0) {
        let whole = 1.0 / found.inside;
        found.sky *= whole;
        found.red *= whole;
        found.green *= whole;
        found.blue *= whole;
    }
    return found;
}
/** Light on a surface that faces along the normal: the sky it sees, and what surfaces send back. */
fn probeIrradiance(light: ProbeLight, n: vec3f) -> vec3f {
    let seen = light.sky.x;
    let v = light.sky.yzw;
    let vn = dot(v, n);
    let l0 = frameExt.skyIrradiance[0].rgb;
    let lx = frameExt.skyIrradiance[1].rgb;
    let ly = frameExt.skyIrradiance[2].rgb;
    let lz = frameExt.skyIrradiance[3].rgb;
    let xx = frameExt.skyIrradiance[4].rgb;
    let yy = frameExt.skyIrradiance[5].rgb;
    let xy = frameExt.skyIrradiance[6].rgb;
    let xz = frameExt.skyIrradiance[7].rgb;
    let yz = frameExt.skyIrradiance[8].rgb;
    let ln = lx * n.x + ly * n.y + lz * n.z;
    let vl = v.x * lx + v.y * ly + v.z * lz;
    let qx = xx * n.x + xy * n.y + xz * n.z;
    let qy = xy * n.x + yy * n.y + yz * n.z;
    let qz = xz * n.x + yz * n.y - (xx + yy) * n.z;
    let mean = seen * l0 + vl / 3.0;
    let slope = seen * ln + l0 * vn + 0.4 * (v.x * qx + v.y * qy + v.z * qz);
    let second = seen * (n.x * qx + n.y * qy + n.z * qz) + vn * ln - vl / 3.0;
    let around = vec3f(light.red.x, light.green.x, light.blue.x);
    let bounce = around + 2.0 / 3.0 * vec3f(dot(light.red.yzw, n), dot(light.green.yzw, n), dot(light.blue.yzw, n));
    return max(mean + 2.0 / 3.0 * slope + 0.25 * second, vec3f(0.0)) + max(bounce, max(around * ${number(LEAST_BOUNCE_3D)}, vec3f(0.0)));
}
/** What a surface reflects from a direction, given what the open sky sends from there. */
fn probeReflection(light: ProbeLight, direction: vec3f, sky: vec3f) -> vec3f {
    let around = vec3f(light.red.x, light.green.x, light.blue.x);
    let bounce = around + vec3f(dot(light.red.yzw, direction), dot(light.green.yzw, direction), dot(light.blue.yzw, direction));
    let seen = clamp(light.sky.x + dot(light.sky.yzw, direction), 0.0, 1.0);
    return mix(sky, sky * seen + max(bounce, max(around * ${number(LEAST_BOUNCE_3D)}, vec3f(0.0))), light.inside);
}
/** The reflection probes a place uses, each picture bent to its box, over what is seen without them. */
fn probePictures(position: vec3f, normal: vec3f, direction: vec3f, roughness: f32, beyond: vec3f) -> vec3f {
    var color = vec3f(0.0);
    var left = 1.0;
    let pictures = u32(frameExt.probeGrid[0].y);
    for (var i = 0u; i < pictures && left > 0.001; i++) {
        let row = ${REFLECTION_TABLE_START_3D / 4}u + i * 4u;
        let taken = probeData[row];
        let size = probeData[row + 1u];
        let middle = probeData[row + 2u];
        let turn = probeData[row + 3u];
        let gap = position - middle.xyz;
        let place = vec3f(turn.x * gap.x - turn.y * gap.z, gap.y, turn.y * gap.x + turn.x * gap.z);
        let past = size.xyz - abs(place);
        if (min(past.x, min(past.y, past.z)) <= -size.w) { continue; }
        let facing = vec3f(turn.x * normal.x - turn.y * normal.z, normal.y, turn.y * normal.x + turn.x * normal.z);
        // Only a surface past the box can be the outside of its wall.
        let outward = max(facing * sign(place), vec3f(0.0)) * size.w * clamp(-past / (size.w * 0.2), vec3f(0.0), vec3f(1.0));
        let deep = min(past - outward, vec3f(0.0));
        let share = smoothstep(0.0, 1.0, 1.0 + min(deep.x, min(deep.y, deep.z)) / size.w) * middle.w * left;
        if (share <= 0.0) { continue; }
        let along = vec3f(turn.x * direction.x - turn.y * direction.z, direction.y, turn.y * direction.x + turn.x * direction.z);
        let ray = select(along, vec3f(0.000001), abs(along) < vec3f(0.000001));
        let inside = clamp(place, -size.xyz, size.xyz);
        let walls = (select(-size.xyz, size.xyz, ray > vec3f(0.0)) - inside) / ray;
        let bent = position + direction * min(walls.x, min(walls.y, walls.z)) - taken.xyz;
        color += textureSampleLevel(reflectionProbes, environmentSampler, bent, i32(taken.w), roughness * frameExt.probeGrid[0].z).rgb
            * turn.z * share;
        left -= share;
    }
    return color + beyond * left;
}
`;

/** What the lighting of a scene with an IndirectLight3D adds to the shaders, by the generator's slots. */
export const INDIRECT_LIGHT_WGSL_3D = Object.freeze({
  declareColor: DECLARE,
  irradiance: /* wgsl */ `probeHere = probesAround(input.worldPosition, s.normal);
        if (probeHere.inside > 0.0) {
            irradiance = mix(irradiance, probeIrradiance(probeHere, s.normal) * mix(1.0, material.params.y, frameExt.probeGrid[0].w), probeHere.inside);
        }`,
  prefiltered: /* wgsl */ `if (probeHere.inside > 0.0 || frameExt.probeGrid[0].y > 0.0) {
            reflectedLight = probeReflection(probeHere, reflected, reflectedLight / max(material.params.y, 0.0001));
            reflectedLight = probePictures(input.worldPosition, s.normal, reflected, s.roughness, reflectedLight) * material.params.y;
        }`
} as const);
export const INDIRECT_LIGHT_EXTENSION_3D: ShaderExtension3D = defineShaderExtension3D({
  key: 'egret.indirect',
  // The light a place has comes before what a material makes of it: skin, silk and eyes tint it and keep it.
  order: -10,
  wgsl: INDIRECT_LIGHT_WGSL_3D
});

/**
 * Writes the scene's part of `frameExt`: nine terms of the sky's light at `sky`, and at `grid` how many volumes and
 * reflection probes there are, the last level of the pictures, and how much of the sky a material's own
 * `environmentIntensity` scales.
 */
export function writeIndirectFrame3D(
  data: Float32Array,
  sky: number,
  grid: number,
  light: IndirectLight3D,
  pictures: number,
  lastLevel: number
): void {
  for (let i = 0; i < SKY_LIGHT_TERMS_3D * 4; i++) data[sky + i] = light.sky.coefficients[i]!;
  data[grid] = light.volumes.length;
  data[grid + 1] = pictures;
  data[grid + 2] = lastLevel;
  data[grid + 3] = light.environmentShare;
}
