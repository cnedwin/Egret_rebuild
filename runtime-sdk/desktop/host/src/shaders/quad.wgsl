// SPDX-License-Identifier: Apache-2.0
// Baseline EGR2 quads: the WGSL counterpart of quadVertex/quadFragment.
struct QuadDraw {
    region: vec4<f32>,
    logical_size: vec2<f32>,
    opacity: f32,
    pad: f32,
};

@group(1) @binding(0) var<uniform> quad: QuadDraw;
@group(2) @binding(0) var page: texture_2d<f32>;

struct QuadIn {
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) color: vec4<f32>,
};

struct QuadOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) color: vec4<f32>,
};

@vertex
fn quad_vertex(v: QuadIn) -> QuadOut {
    let p = v.position / quad.logical_size;
    var out: QuadOut;
    out.position = vec4<f32>(2.0 * p.x - 1.0, 1.0 - 2.0 * p.y, 0.0, 1.0);
    out.uv = v.uv;
    out.color = v.color;
    return out;
}

@fragment
fn quad_fragment(input: QuadOut) -> @location(0) vec4<f32> {
    let size = vec2<f32>(textureDimensions(page));
    let lo_texel = round_up_half(quad.region.xy * size);
    let hi_texel = round_up_half(quad.region.zw * size) - vec2<i32>(1);
    let texel = clamp(vec2<i32>(floor(input.uv * size)), lo_texel, hi_texel);
    let texel_value = textureLoad(page, texel, 0);
    let a = quad.opacity * input.color.a * texel_value.a;
    return vec4<f32>(texel_value.rgb * linear_rgb(input.color.rgb) * a, a);
}
