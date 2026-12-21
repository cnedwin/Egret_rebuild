// SPDX-License-Identifier: Apache-2.0
// Copy the finished stage into its letterboxed window rectangle, texel for texel.
struct Present {
    origin: vec2<f32>,
    encode: u32,
    pad: u32,
};

@group(0) @binding(0) var stage: texture_2d<f32>;
@group(0) @binding(1) var<uniform> present: Present;

@vertex
fn present_vertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4<f32> {
    var p = vec2<f32>(-1.0, -1.0);
    if (id == 1u) {
        p = vec2<f32>(3.0, -1.0);
    } else if (id == 2u) {
        p = vec2<f32>(-1.0, 3.0);
    }
    return vec4<f32>(p, 0.0, 1.0);
}

@fragment
fn present_fragment(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<i32>(textureDimensions(stage));
    let at = clamp(vec2<i32>(position.xy - present.origin), vec2<i32>(0), size - vec2<i32>(1));
    let color = textureLoad(stage, at, 0);
    if (present.encode != 0u) {
        return vec4<f32>(display_rgb(color.rgb), 1.0);
    }
    return vec4<f32>(color.rgb, 1.0);
}
