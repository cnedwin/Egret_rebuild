// SPDX-License-Identifier: Apache-2.0
// Shared color and clip helpers. This is a WGSL port of the iOS Quad.metal
// recipe so every native host produces the same encoded pixels.
fn linear_rgb(code: vec3<f32>) -> vec3<f32> {
    return select(code / 12.92, pow((code + 0.055) / 1.055, vec3<f32>(2.4)), code > vec3<f32>(0.04045));
}

fn display_rgb(value: vec3<f32>) -> vec3<f32> {
    return select(12.92 * value, 1.055 * pow(max(value, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055,
        value > vec3<f32>(0.0031308));
}

// Metal's round() rounds halves away from zero. Every caller passes a
// non-negative value, where this is the same rule.
fn round_up_half(value: vec2<f32>) -> vec2<i32> {
    return vec2<i32>(floor(value + 0.5));
}

struct ClipRow {
    // inverse[0..4], then inverse[4..6] with rect.xy, then rect.zw.
    a: vec4<f32>,
    b: vec4<f32>,
    c: vec4<f32>,
};

struct Clips {
    count: u32,
    pad: u32,
    scale: vec2<f32>,
    rows: array<ClipRow, 8>,
};

@group(1) @binding(1) var<uniform> clips: Clips;

fn inside_affine_clips(pixel: vec2<f32>) -> bool {
    // The fragment position is the physical pixel center. Convert to the
    // logical stage before inverting each clip.
    let stage = pixel * clips.scale;
    for (var i = 0u; i < clips.count && i < 8u; i = i + 1u) {
        let row = clips.rows[i];
        let local = vec2<f32>(row.a.x * stage.x + row.a.z * stage.y + row.b.x,
            row.a.y * stage.x + row.a.w * stage.y + row.b.y) - row.b.zw;
        let extent = row.c.xy;
        // The conjunction also refuses non-finite values and keeps the
        // half-open right and lower edges.
        if (!all(local >= vec2<f32>(0.0)) || !all(local < extent)) {
            return false;
        }
    }
    return true;
}
