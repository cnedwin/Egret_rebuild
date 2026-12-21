// SPDX-License-Identifier: Apache-2.0
// Isolated effect groups: blur, glow spread and the final composite. The
// scalar layout mirrors FilterParams in runtime-sdk/ios/app/MetalProject2D.m.
struct Filter {
    operation: i32,
    radius: i32,
    dx: i32,
    dy: i32,
    has_matrix: u32,
    has_glow: u32,
    inner: u32,
    knockout: u32,
    outline: u32,
    glow_rgb: u32,
    strength: f32,
    alpha: f32,
    matrix: array<vec4<f32>, 5>,
    has_mask: u32,
    pad: u32,
    logical_scale: vec2<f32>,
    mask_inverse_a: vec4<f32>,
    mask_inverse_b: vec4<f32>,
    mask_rect: vec4<f32>,
};

@group(1) @binding(0) var<uniform> filt: Filter;
@group(2) @binding(0) var content: texture_2d<f32>;
@group(2) @binding(1) var spread: texture_2d<f32>;
@group(2) @binding(2) var mask: texture_2d<f32>;

@vertex
fn filter_vertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4<f32> {
    var p = vec2<f32>(-1.0, -1.0);
    if (id == 1u) {
        p = vec2<f32>(3.0, -1.0);
    } else if (id == 2u) {
        p = vec2<f32>(-1.0, 3.0);
    }
    return vec4<f32>(p, 0.0, 1.0);
}

// A half-float plane may hold alpha above one where additive draws overlap;
// the 8-bit plane saturates it. Read it as the 8-bit plane would.
fn bounded(value: vec4<f32>) -> vec4<f32> {
    return vec4<f32>(value.rgb, min(value.a, 1.0));
}

fn read_content(at: vec2<i32>) -> vec4<f32> {
    let size = vec2<i32>(textureDimensions(content));
    if (any(at < vec2<i32>(0)) || any(at >= size)) {
        return vec4<f32>(0.0);
    }
    return bounded(textureLoad(content, at, 0));
}

fn read_spread(at: vec2<i32>) -> vec4<f32> {
    let size = vec2<i32>(textureDimensions(spread));
    if (any(at < vec2<i32>(0)) || any(at >= size)) {
        return vec4<f32>(0.0);
    }
    return bounded(textureLoad(spread, at, 0));
}

fn spread_alpha(from_spread: bool, at: vec2<i32>, axis: vec2<i32>) -> f32 {
    var sum = 0.0;
    for (var i = -filt.radius; i <= filt.radius; i = i + 1) {
        var a = 0.0;
        if (from_spread) {
            a = read_spread(at + i * axis).a;
        } else {
            a = read_content(at + i * axis).a;
        }
        if (filt.outline != 0u) {
            sum = max(sum, a);
        } else {
            sum = sum + a;
        }
    }
    if (filt.outline != 0u) {
        return sum;
    }
    return sum / f32(2 * filt.radius + 1);
}

fn matrix_at(index: i32) -> f32 {
    return filt.matrix[index / 4][index % 4];
}

@fragment
fn filter_fragment(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let at = vec2<i32>(position.xy);
    if (filt.operation < 2) {
        var axis = vec2<i32>(1, 0);
        if (filt.operation != 0) {
            axis = vec2<i32>(0, 1);
        }
        var sum = vec4<f32>(0.0);
        for (var i = -filt.radius; i <= filt.radius; i = i + 1) {
            sum = sum + read_content(at + i * axis);
        }
        return sum / f32(2 * filt.radius + 1);
    }
    if (filt.operation == 2) {
        return vec4<f32>(0.0, 0.0, 0.0, spread_alpha(false, at - vec2<i32>(filt.dx, filt.dy), vec2<i32>(1, 0)));
    }
    // The effect has already sampled its complete inputs. Clip only the
    // final composite, including blur, glow and mask.
    if (clips.count != 0u && !inside_affine_clips(position.xy)) {
        discard;
    }
    var c = bounded(textureLoad(content, at, 0));
    if (filt.has_matrix != 0u) {
        var straight = vec4<f32>(0.0, 0.0, 0.0, c.a);
        if (c.a > 0.0) {
            straight = vec4<f32>(display_rgb(saturate(c.rgb / c.a)), c.a);
        }
        var result = vec4<f32>(0.0);
        for (var row = 0; row < 4; row = row + 1) {
            let m = vec4<f32>(matrix_at(row * 5), matrix_at(row * 5 + 1), matrix_at(row * 5 + 2), matrix_at(row * 5 + 3));
            result[row] = saturate(dot(m, straight) + matrix_at(row * 5 + 4) / 255.0);
        }
        c = vec4<f32>(linear_rgb(result.rgb) * result.a, result.a);
    }
    if (filt.has_glow != 0u) {
        let halo = spread_alpha(true, at, vec2<i32>(0, 1));
        let glow = linear_rgb(vec3<f32>(f32((filt.glow_rgb >> 16u) & 255u), f32((filt.glow_rgb >> 8u) & 255u),
            f32(filt.glow_rgb & 255u)) / 255.0);
        if (filt.inner != 0u) {
            let k = saturate((1.0 - halo) * filt.strength) * filt.alpha;
            if (filt.knockout != 0u) {
                c = vec4<f32>(glow, 1.0) * k * c.a;
            } else {
                c = vec4<f32>(mix(c.rgb, glow * c.a, k), c.a);
            }
        } else {
            var k = saturate(halo * filt.strength);
            if (filt.outline != 0u) {
                k = halo;
            }
            k = k * filt.alpha;
            let edge = vec4<f32>(glow, 1.0) * k * (1.0 - c.a);
            if (filt.knockout != 0u) {
                c = edge;
            } else {
                c = c + edge;
            }
        }
    }
    // The mask is a top-left resident alpha image sampled only by the composite.
    if (filt.has_mask != 0u) {
        let stage = position.xy * filt.logical_scale;
        let inv_a = filt.mask_inverse_a;
        let inv_b = filt.mask_inverse_b;
        let local = vec2<f32>(inv_a.x * stage.x + inv_a.z * stage.y + inv_b.x,
            inv_a.y * stage.x + inv_a.w * stage.y + inv_b.y) - filt.mask_rect.xy;
        let extent = filt.mask_rect.zw;
        if (!all(local >= vec2<f32>(0.0)) || !all(local < extent)) {
            return vec4<f32>(0.0);
        }
        let uv = local / extent;
        let size = textureDimensions(mask);
        let texel = min(vec2<u32>(floor(uv * vec2<f32>(size))), size - vec2<u32>(1u));
        c = c * textureLoad(mask, texel, 0).a;
    }
    return c;
}
