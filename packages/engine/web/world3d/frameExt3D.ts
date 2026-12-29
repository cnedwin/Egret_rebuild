// SPDX-License-Identifier: Apache-2.0
// The second uniform block of a view, `frameExt` in WGSL: what motion, weather and indirect light need beyond the
// frame block that every draw reads. Bound only by pipelines with an extension, and written only for views that have
// one, so a scene without them uploads what it always has.

/** Floats in the block. */
export const FRAME_EXT_FLOATS_3D = 160;
/** Offsets in floats. Matrices are of the camera without jitter and follow OpenGL clip conventions, as `frame`'s do. */
export const FRAME_EXT_OFFSETS_3D = Object.freeze({
  viewProjection: 0,
  previousViewProjection: 16,
  inverseViewProjection: 32,
  /** In clip space: this frame's x and y, the last frame's x and y. Temporal antialiasing writes them. */
  jitter: 48,
  /** Width and height the scene is drawn at, then those of the output. */
  size: 52,
  /** Seconds, the last frame's seconds, number of the frame, seconds between the two. */
  time: 56,
  /** Wetness, snow, rain, gustiness; each 0 to 1. */
  weather: 60,
  /** Where the wind blows to, x and z of a unit vector; its speed in meters a second; phase of the gusts in radians. */
  wind: 64,
  /** The last frame's wind. */
  previousWind: 68,
  /** Second-order spherical harmonics of the sky's light, nine vec4f. The probe lighting writes them. */
  skyIrradiance: 72,
  /** Eight vec4f that lay out the light probes. The probe lighting writes them. */
  probeGrid: 108,
  /** Five vec4f nobody has yet. Whoever takes one says so here and in the struct. */
  spare: 140
} as const);

/** Declares `frameExt` and the other bindings a view's extended group has besides the default ones. */
export const FRAME_EXT_WGSL_3D = /* wgsl */ `
struct FrameExt {
    viewProjection: mat4x4f,           // without jitter, as the next two
    previousViewProjection: mat4x4f,
    inverseViewProjection: mat4x4f,
    jitter: vec4f,                     // clip space: this frame's xy, the last frame's xy
    size: vec4f,                       // width and height of the scene, then of the output
    time: vec4f,                       // seconds, the last frame's seconds, frame number, seconds between them
    weather: vec4f,                    // wetness, snow, rain, gustiness
    wind: vec4f,                       // direction x and z, meters a second, phase of the gusts
    previousWind: vec4f,
    skyIrradiance: array<vec4f, 9>,
    probeGrid: array<vec4f, 8>,
    spare: array<vec4f, 5>,
}
@group(0) @binding(9) var<uniform> frameExt: FrameExt;
`;
/** What a color module has besides; a depth pass does not bind them. */
export const FRAME_EXT_COLOR_WGSL_3D = /* wgsl */ `@group(0) @binding(10) var<storage, read> probeData: array<vec4f>;
@group(0) @binding(11) var reflectionProbes: texture_cube_array<f32>;
@group(0) @binding(12) var<storage, read> previousData: array<vec4f>;
`;
