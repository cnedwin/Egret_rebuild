// SPDX-License-Identifier: Apache-2.0
import { PATCH_METRES, WAVE_RMS } from './water-fft-math.mjs';

// One workgroup owns a complete row or column. Each pair of locations
// has one writer in a stage, followed by a barrier outside the branch.
export function inverseSource(n, vertical) {
  const read = vertical
    ? 'line[permuted] = modes[index];'
    : `let a = modes[index];
    let opposite = ((N - lane) % N) + N * ((N - group.x) % N);
    let b = modes[opposite];
    let theta = a.z * clock.x;
    let c = cos(theta);
    let s = sin(theta);
    line[permuted] = vec2f((a.x + b.x) * c + (a.y + b.y) * s,
                            (a.y - b.y) * c - (a.x - b.x) * s);`;
  return /* wgsl */ `
const N = ${n}u;
@group(0) @binding(0) var<storage, read> modes: array<${vertical ? 'vec2f' : 'vec4f'}>;
@group(0) @binding(1) var<storage, read_write> result: array<vec2f>;
${vertical ? '' : '@group(0) @binding(2) var<uniform> clock: vec4f;'}
var<workgroup> line: array<vec2f, ${n}>;
@compute @workgroup_size(${n})
fn inverse(@builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
    let index = ${vertical ? 'group.x + N * lane' : 'lane + N * group.x'};
    let permuted = reverseBits(lane) >> ${32 - Math.log2(n)}u;
    ${read}
    workgroupBarrier();
    for (var span = 2u; span <= N; span = span * 2u) {
        if (lane < N / 2u) {
            let stepSize = span / 2u;
            let sub = lane % stepSize;
            let lo = (lane / stepSize) * span + sub;
            let hi = lo + stepSize;
            let phase = 6.283185307 * f32(sub) / f32(span);
            let twist = vec2f(cos(phase), sin(phase));
            let a = line[lo];
            let b = line[hi];
            let rotated = vec2f(dot(b, vec2f(twist.x, -twist.y)), dot(b, twist.yx));
            line[lo] = a + rotated;
            line[hi] = a - rotated;
        }
        workgroupBarrier();
    }
    result[index] = line[lane] / f32(N);
}
`;
}

// A periodic four-wave *visual reference*. The same RMS scale, sample
// positions, surface shading and camera as the FFT, not an Egret frame.
export function fourWaveSource(n) {
  return /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> waves: array<vec2f>;
@group(0) @binding(1) var<uniform> clock: vec4f;
@compute @workgroup_size(${n})
fn four(@builtin(local_invocation_index) x: u32, @builtin(workgroup_id) group: vec3u) {
    let p = vec2f(f32(x), f32(group.x)) * (6.283185307 / ${n}.0);
    var cycle = array<vec2f, 4>(vec2f(5, 2), vec2f(4, 7), vec2f(11, -8), vec2f(-11, 19));
    var height = array<f32, 4>(1.0, 0.55, 0.30, 0.16);
    var value = 0.0;
    for (var j = 0; j < 4; j++) {
        let omega = sqrt((9.81 * 6.283185307 / ${PATCH_METRES}.0) * length(cycle[j]));
        value += height[j] * sin(dot(cycle[j], p) - omega * clock.x);
    }
    let amplitude = ${WAVE_RMS} * sqrt(2.0 / (1.0 + 0.55*0.55 + 0.30*0.30 + 0.16*0.16));
    waves[x + group.x * ${n}u] = vec2f(amplitude * value, 0.0);
}
`;
}

export function viewSource(n) {
  return /* wgsl */ `
const N = ${n}u;
const EDGE = ${PATCH_METRES}.0;
const DX = EDGE / f32(N);
const EYE = vec3f(0.0, 4.0, 25.0);
const TILT = 0.20;
const HALF_FOV = 0.46630766;
@group(0) @binding(0) var<storage, read> surface: array<vec2f>;
@group(0) @binding(1) var<uniform> clock: vec4f;

fn height(x: u32, z: u32) -> f32 {
    return surface[x % N + (z % N) * N].x;
}
fn sunlight() -> vec3f {
    return normalize(vec3f(0.37, 0.19, -0.91));
}
fn skyColor(ray: vec3f) -> vec3f {
    let facing = max(0.0, dot(sunlight(), ray));
    let base = mix(vec3f(0.84, 0.81, 0.73), vec3f(0.2, 0.43, 0.74), smoothstep(0.0, 0.55, ray.y));
    return base + vec3f(1.0, 0.74, 0.40) * (0.24 * pow(facing, 22.0) + 3.0 * pow(facing, 2500.0));
}
struct Sky {
    @builtin(position) clip: vec4f,
    @location(0) ray: vec3f,
}
@vertex fn skyVertex(@builtin(vertex_index) id: u32) -> Sky {
    let xy = vec2f(f32((id << 1u) & 2u), f32(id & 2u)) * 2.0 - vec2f(1.0);
    let y = xy.y * HALF_FOV;
    let ray = vec3f(xy.x * HALF_FOV * clock.y, y * cos(TILT) - sin(TILT), -cos(TILT) - y * sin(TILT));
    return Sky(vec4f(xy, 1.0, 1.0), ray);
}
@fragment fn skyFragment(v: Sky) -> @location(0) vec4f {
    return vec4f(skyColor(normalize(v.ray)), 1.0);
}

struct Vertex {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) slope: vec2f,
}
@vertex fn waterVertex(@builtin(vertex_index) id: u32, @builtin(instance_index) tile: u32) -> Vertex {
    var corners = array<vec2u, 6>(vec2u(0,0), vec2u(0,1), vec2u(1,0), vec2u(1,0), vec2u(0,1), vec2u(1,1));
    let cell = id / 6u;
    let grid = vec2u(cell % N, cell / N) + corners[id % 6u];
    let x = grid.x;
    let z = grid.y;
    let dx = height(x + 1u, z) - height(x + N - 1u, z);
    let dz = height(x, z + 1u) - height(x, z + N - 1u);
    let place = vec2f(grid) * DX + (vec2f(f32(tile % 3u), f32(tile / 3u)) - vec2f(1.5)) * EDGE;
    let world = vec3f(place.x, height(x, z), place.y);
    let v = world - EYE;
    let distanceForward = -v.z * cos(TILT) - v.y * sin(TILT);
    let y = v.y * cos(TILT) - v.z * sin(TILT);
    let clip = vec4f(v.x / (HALF_FOV * clock.y), y / HALF_FOV, distanceForward - 0.1, distanceForward);
    return Vertex(clip, world, vec2f(dx, dz) / (2.0 * DX));
}
@fragment fn waterFragment(v: Vertex) -> @location(0) vec4f {
    let view = normalize(v.world - EYE);
    let d = distance(v.world, EYE);
    let slope = v.slope * (1.0 - 0.6 * smoothstep(25.0, 88.0, d));
    let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
    let reflection = reflect(view, n);
    let fresnel = 0.05 + 0.95 * pow(1.0 - clamp(-dot(view, n), 0.0, 1.0), 5.0);
    let sea = mix(vec3f(0.02, 0.16, 0.24), vec3f(0.07, 0.43, 0.45), smoothstep(-0.58, 0.64, v.world.y));
    let color = mix(sea, skyColor(reflection), fresnel);
    return vec4f(mix(color, skyColor(view), smoothstep(50.0, 90.0, d)), 1.0);
}
`;
}
