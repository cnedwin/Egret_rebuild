// SPDX-License-Identifier: Apache-2.0
// The PC post chain over the half-float stage. The stage is averaged over a
// few logical pixels, where thin strokes such as text no longer reach the
// threshold, and the threshold rises with the brightness around each texel,
// so a wide bright area glows at its edges while a small light glows whole.
// What passes is blurred through a 13-tap pyramid and tented back up. One
// composite then screens that glow over the stage, grades, vignettes, adds
// grain and dithers into the sRGB output. A supersampled stage is twice the
// output in each direction; the composite's tap at each output pixel's centre
// then lands on the shared corner of two-by-two stage pixels and averages
// them, and with the chain off post_resolve does only that.
// common.wgsl supplies linear_rgb and display_rgb.
struct Level {
    source_texel: vec2<f32>,
    target_texel: vec2<f32>,
    threshold: f32,
    knee: f32,
    radius: f32,
    surround: f32,
};

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var filtering: sampler;
@group(0) @binding(2) var<uniform> level: Level;
// The threshold pass reads the wider average here, the composite the stage.
@group(0) @binding(3) var second: texture_2d<f32>;

@vertex
fn post_vertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4<f32> {
    var p = vec2<f32>(-1.0, -1.0);
    if (id == 1u) {
        p = vec2<f32>(3.0, -1.0);
    } else if (id == 2u) {
        p = vec2<f32>(-1.0, 3.0);
    }
    return vec4<f32>(p, 0.0, 1.0);
}

fn tap(uv: vec2<f32>) -> vec3<f32> {
    return textureSampleLevel(source, filtering, uv, 0.0).rgb;
}

// Half the size: one bilinear tap at the centre of each 2x2 block is their mean.
@fragment
fn post_down_box(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
    return vec4<f32>(tap(p.xy * level.target_texel), 1.0);
}

// Keep what passes a soft threshold on the largest channel. `second` holds the
// same frame averaged four times wider.
@fragment
fn post_down_bright(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = p.xy * level.target_texel;
    let c = min(tap(uv), vec3<f32>(64.0));
    let m = max(c.r, max(c.g, c.b));
    let around = min(textureSampleLevel(second, filtering, uv, 0.0).rgb, vec3<f32>(64.0));
    let threshold = max(level.threshold, level.surround * max(around.r, max(around.g, around.b)));
    var soft = clamp(m - threshold + level.knee, 0.0, 2.0 * level.knee);
    soft = soft * soft / (4.0 * level.knee + 1e-5);
    return vec4<f32>(c * (max(soft, m - threshold) / max(m, 1e-5)), 1.0);
}

// Thirteen taps (Jimenez, 2014) blur while halving and do not flicker the way
// a box does when bright texels move.
@fragment
fn post_down_blur(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = p.xy * level.target_texel;
    let t = level.source_texel;
    let a = tap(uv + t * vec2<f32>(-2.0, -2.0));
    let b = tap(uv + t * vec2<f32>(0.0, -2.0));
    let c = tap(uv + t * vec2<f32>(2.0, -2.0));
    let d = tap(uv + t * vec2<f32>(-2.0, 0.0));
    let e = tap(uv);
    let f = tap(uv + t * vec2<f32>(2.0, 0.0));
    let g = tap(uv + t * vec2<f32>(-2.0, 2.0));
    let h = tap(uv + t * vec2<f32>(0.0, 2.0));
    let i = tap(uv + t * vec2<f32>(2.0, 2.0));
    let j = tap(uv + t * vec2<f32>(-1.0, -1.0));
    let k = tap(uv + t * vec2<f32>(1.0, -1.0));
    let l = tap(uv + t * vec2<f32>(-1.0, 1.0));
    let m = tap(uv + t * vec2<f32>(1.0, 1.0));
    let sum = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
    return vec4<f32>(sum, 1.0);
}

// A 3x3 tent over the smaller level. The pipeline either replaces the target
// or mixes into it by the scatter constant.
@fragment
fn post_up(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = p.xy * level.target_texel;
    let d = vec4<f32>(level.source_texel.x, level.source_texel.y, -level.source_texel.x, 0.0) * level.radius;
    var s = tap(uv - d.xy);
    s = s + tap(uv - d.wy) * 2.0;
    s = s + tap(uv - d.zy);
    s = s + tap(uv + d.zw) * 2.0;
    s = s + tap(uv) * 4.0;
    s = s + tap(uv + d.xw) * 2.0;
    s = s + tap(uv + d.zy);
    s = s + tap(uv + d.wy) * 2.0;
    s = s + tap(uv + d.xy);
    return vec4<f32>(s / 16.0, 1.0);
}

struct Look {
    out_texel: vec2<f32>,
    exposure: f32,
    bloom: f32,
    contrast: f32,
    saturation: f32,
    warmth: f32,
    vignette: f32,
    grain: f32,
    frame: u32,
    pad0: u32,
    pad1: u32,
};

// The composite reads the glow through `source` and the stage through `second`.
@group(0) @binding(4) var<uniform> look: Look;

// The supersampled stage averaged down to the output in linear light, for the
// image presented and captured when the chain is off.
@fragment
fn post_resolve(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
    return textureSampleLevel(source, filtering, p.xy * level.target_texel, 0.0);
}

fn noise(v: vec3<u32>) -> f32 {
    var x = v.x * 1664525u + v.y * 1013904223u + v.z * 2654435761u;
    x = x ^ (x >> 16u);
    x = x * 0x7feb352du;
    x = x ^ (x >> 15u);
    x = x * 0x846ca68bu;
    x = x ^ (x >> 16u);
    return f32(x >> 8u) / 16777216.0;
}

@fragment
fn post_composite(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = p.xy * look.out_texel;
    // At the same size the tap lands on a texel centre and reads it exactly.
    let base = clamp(textureSampleLevel(second, filtering, uv, 0.0).rgb * look.exposure, vec3<f32>(0.0), vec3<f32>(1.0));
    let glow = max(textureSampleLevel(source, filtering, uv, 0.0).rgb * look.bloom, vec3<f32>(0.0));
    // Screen the glow over the stage: what the game drew is unchanged where
    // nothing glows, and the glow never clips.
    let c = base + (vec3<f32>(1.0) - base) * (vec3<f32>(1.0) - exp(-glow));
    // Grade in display code values.
    var e = display_rgb(c);
    let luma = dot(e, vec3<f32>(0.2126, 0.7152, 0.0722));
    e = mix(vec3<f32>(luma), e, look.saturation);
    e = (e - vec3<f32>(0.5)) * look.contrast + vec3<f32>(0.5);
    e = e + look.warmth * 0.06 * (luma - 0.5) * vec3<f32>(1.0, 0.0, -1.0);
    // The vignette follows the frame's own ellipse and darkens the corners most.
    let r = length((uv - vec2<f32>(0.5)) * 2.0) * 0.70710678;
    e = e * (1.0 - look.vignette * smoothstep(0.6, 1.0, r));
    let px = vec2<u32>(p.xy);
    // Grain changes every frame and stays out of the deepest blacks and whites.
    let grain = noise(vec3<u32>(px, look.frame + 1u)) - 0.5;
    e = e + look.grain * 0.06 * grain * (1.0 - abs(2.0 * luma - 1.0));
    // A fixed triangular dither of one code value keeps gradients from banding.
    let dither = noise(vec3<u32>(px, 0x9e3779b9u)) + noise(vec3<u32>(px.yx, 0x85ebca6bu)) - 1.0;
    e = e + vec3<f32>(dither / 255.0);
    return vec4<f32>(linear_rgb(clamp(e, vec3<f32>(0.0), vec3<f32>(1.0))), 1.0);
}
