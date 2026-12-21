// SPDX-License-Identifier: Apache-2.0
// Project 2D draws: the WGSL counterpart of projectVertex/projectFragment
// and the two-color tint variant in runtime-sdk/ios/app/Quad.metal.
struct Draw {
    region: vec4<f32>,
    logical_trim: vec4<i32>,
    tint_light: vec4<f32>,
    tint_dark: vec4<f32>,
    logical_size: vec2<f32>,
    opacity: f32,
    turn: i32,
    linear_filter: u32,
    coded_output: u32,
    pad0: u32,
    pad1: u32,
};

@group(0) @binding(0) var codes: texture_2d<f32>;
@group(1) @binding(0) var<uniform> draw: Draw;
@group(2) @binding(0) var page: texture_2d<f32>;

struct VertexIn {
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) color: vec4<f32>,
    @location(3) light: vec4<f32>,
};

struct ProjectOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) tint: vec4<f32>,
    @location(2) light: vec4<f32>,
};

@vertex
fn project_vertex(v: VertexIn) -> ProjectOut {
    let p = v.position / draw.logical_size;
    var out: ProjectOut;
    out.position = vec4<f32>(2.0 * p.x - 1.0, 1.0 - 2.0 * p.y, 0.0, 1.0);
    out.uv = v.uv;
    out.tint = v.color;
    out.light = v.light;
    return out;
}

fn project_tap(start: vec2<i32>, lo: vec2<i32>, end: vec2<i32>) -> vec4<f32> {
    var at = start;
    if (draw.turn >= 0) {
        let local = clamp(at, vec2<i32>(0), draw.logical_trim.xy - vec2<i32>(1)) - draw.logical_trim.zw;
        let packed_size = end - lo;
        var extent = packed_size;
        if ((draw.turn & 1) != 0) {
            extent = packed_size.yx;
        }
        if (any(local < vec2<i32>(0)) || any(local >= extent)) {
            return vec4<f32>(0.0);
        }
        if (draw.turn == 1) {
            at = vec2<i32>(extent.y - 1 - local.y, local.x);
        } else if (draw.turn == 2) {
            at = extent - vec2<i32>(1) - local;
        } else if (draw.turn == 3) {
            at = vec2<i32>(local.y, extent.x - 1 - local.x);
        } else {
            at = local;
        }
        at = at + lo;
    } else {
        at = clamp(at, lo, end - vec2<i32>(1));
    }
    // Pages also feed the baseline quad path, which needs straight sRGB.
    // Apply the shared canonical byte table before blending translucent taps.
    let texel_value = textureLoad(page, at, 0);
    if (texel_value.a == 1.0) {
        return texel_value;
    }
    if (texel_value.a == 0.0) {
        return vec4<f32>(0.0);
    }
    let straight = vec3<i32>(floor(saturate(display_rgb(texel_value.rgb)) * 255.0 + 0.5));
    let row = i32(floor(texel_value.a * 255.0 + 0.5));
    let premultiplied = vec3<f32>(textureLoad(codes, vec2<i32>(straight.r, row), 0).r,
        textureLoad(codes, vec2<i32>(straight.g, row), 0).r, textureLoad(codes, vec2<i32>(straight.b, row), 0).r);
    return vec4<f32>(linear_rgb(premultiplied), texel_value.a);
}

fn sample_page(uv: vec2<f32>) -> vec4<f32> {
    let size = vec2<f32>(textureDimensions(page));
    let lo = round_up_half(draw.region.xy * size);
    let end = round_up_half(draw.region.zw * size);
    var q = uv * size;
    if (draw.turn >= 0) {
        q = uv * vec2<f32>(draw.logical_trim.xy);
    }
    if (draw.linear_filter != 0u) {
        let p = q - 0.5;
        let w = fract(p);
        let at = vec2<i32>(floor(p));
        return mix(mix(project_tap(at, lo, end), project_tap(at + vec2<i32>(1, 0), lo, end), w.x),
            mix(project_tap(at + vec2<i32>(0, 1), lo, end), project_tap(at + vec2<i32>(1, 1), lo, end), w.x), w.y);
    }
    return project_tap(vec2<i32>(floor(q)), lo, end);
}

@fragment
fn project_fragment(input: ProjectOut) -> @location(0) vec4<f32> {
    if (clips.count != 0u && !inside_affine_clips(input.position.xy)) {
        discard;
    }
    let c = sample_page(input.uv);
    let value = vec4<f32>(c.rgb * linear_rgb(input.tint.rgb) * input.light.rgb, c.a)
        * (draw.opacity * input.tint.a * input.light.a);
    // Match the browser's encoded blend recipe after ordinary linear tint.
    if (draw.coded_output != 0u) {
        let a = saturate(value.a);
        var rgb = vec3<f32>(0.0);
        if (a > 0.0) {
            rgb = a * display_rgb(saturate(value.rgb / a));
        }
        return vec4<f32>(rgb, a);
    }
    return value;
}

struct TintIn {
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) color: vec4<f32>,
    @location(3) light: vec4<f32>,
    @location(4) dark: vec3<f32>,
};

struct TintOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) tint: vec4<f32>,
    @location(2) light: vec4<f32>,
    @location(3) dark: vec3<f32>,
};

@vertex
fn tint_vertex(v: TintIn) -> TintOut {
    let p = v.position / draw.logical_size;
    var out: TintOut;
    out.position = vec4<f32>(2.0 * p.x - 1.0, 1.0 - 2.0 * p.y, 0.0, 1.0);
    out.uv = v.uv;
    out.tint = v.color;
    out.light = v.light;
    out.dark = v.dark;
    return out;
}

@fragment
fn tint_fragment(input: TintOut) -> @location(0) vec4<f32> {
    if (clips.count != 0u && !inside_affine_clips(input.position.xy)) {
        discard;
    }
    let c = sample_page(input.uv);
    // The shared two-color recipe used by the GLES, Metal and Web paths.
    let a = saturate(c.a);
    let p = clamp(c.rgb, vec3<f32>(0.0), vec3<f32>(a));
    let v = p * (linear_rgb(input.tint.rgb) * input.light.rgb) + (vec3<f32>(a) - p) * input.dark;
    let factor = draw.opacity * input.tint.a * input.light.a * draw.tint_light.w;
    let light = draw.tint_light.xyz;
    let dark = draw.tint_dark.xyz;
    return vec4<f32>(factor * (v * light + (vec3<f32>(a) - v) * dark), factor * a);
}
