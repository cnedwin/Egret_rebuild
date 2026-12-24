// SPDX-License-Identifier: Apache-2.0
// The template around the functions of a custom 2D shader. The players of all systems keep the rules written here, each
// in its own language, so that a function gets the same numbers and has its result shown alike in all of them and in a page.
//
// Colours. A player keeps linear light, premultiplied, in what it draws to and in what it samples. A function works with
// the codes that a page has: sRGB from 0 to 1, straight, or multiplied by alpha for a source of an Egret 5 filter. Here
// `S2DColor` holds straight codes with alpha, which `s2d_given` turns into the kind that the function has.
//
// Order for a pixel of a draw: the picture is read, the tints of the object are applied in linear light, the function runs,
// and the opacity of the object counts after it. `s2d_source` gives the picture with its tints as well, so the colour that
// the function is called with is `s2d_source(uv)`. A source of an Egret 5 filter applies tint and opacity by itself, with
// `s2d_tint`, so for it neither is applied here.
//
// The host puts in front of this file `common.wgsl` and the constants of the program: S2D_HEAD (2 where a row begins with
// the matrix of the node, or 0), S2D_PREMULTIPLIED, S2D_TINTS (the source applies its tint), S2D_MOVES (it has a vertex
// function), S2D_FILTERS (it is a filter), and S2D_DATA, S2D_REPEAT and S2D_SMOOTH with a bit for each of its extra pictures.

struct S2DFrame {
    // The size of the stage in its own units and in pixels.
    logical: vec2<f32>,
    physical: vec2<f32>,
    time: f32,
    // S2D_LINEAR and the flags of the use of the program.
    flags: u32,
    // The row of a filter in the window that is bound. A draw has it at its vertices.
    row: u32,
    // The cells of a filter.
    columns: u32,
    rows: u32,
    pad0: u32,
    pad1: u32,
    pad2: u32,
    // What the uv of a filter run over, in units of the stage: left, top, width, height.
    bounds: vec4<f32>,
};
const S2D_CODES = 1u;
const S2D_SOFT_PICTURE = 2u;
const S2D_SOFT_RESULT = 4u;
const S2D_LINEAR = 16u;

@group(0) @binding(0) var s2d_table: texture_2d<f32>;
@group(1) @binding(0) var<uniform> s2d_frame: S2DFrame;
@group(2) @binding(0) var s2d_page: texture_2d<f32>;
@group(2) @binding(1) var s2d_extra0: texture_2d<f32>;
@group(2) @binding(2) var s2d_extra1: texture_2d<f32>;
@group(2) @binding(3) var s2d_extra2: texture_2d<f32>;
@group(2) @binding(4) var s2d_extra3: texture_2d<f32>;
@group(2) @binding(5) var s2d_canvas: texture_2d<f32>;
@group(3) @binding(0) var<uniform> s2d_rows: array<vec4<f32>, 1024>;

// What the bridge functions of a pixel or a corner read.
var<private> s2d_at: vec2<f32>;
var<private> s2d_row: u32;
var<private> s2d_light: vec4<f32>;
var<private> s2d_dark: vec3<f32>;
var<private> s2d_region: vec4<f32>;
var<private> s2d_trim: vec4<i32>;
var<private> s2d_turn: i32;

fn s2d_param(slot: i32) -> vec4<f32> { return s2d_rows[s2d_row + S2D_HEAD + u32(slot)]; }
fn s2d_time() -> f32 { return s2d_frame.time; }
// From units of the stage to those of the node, whose matrix stands before the parameters: a b c d, tx ty 0 0.
fn s2d_to_local(at: vec2<f32>) -> vec2<f32> {
    let m = s2d_rows[s2d_row];
    return vec2<f32>(m.x * at.x + m.z * at.y, m.y * at.x + m.w * at.y) + s2d_rows[s2d_row + 1u].xy;
}
fn s2d_to_stage(local: vec2<f32>) -> vec2<f32> {
    let m = s2d_rows[s2d_row];
    let p = local - s2d_rows[s2d_row + 1u].xy;
    let det = m.x * m.w - m.y * m.z;
    return vec2<f32>(m.w * p.x - m.z * p.y, m.x * p.y - m.y * p.x) / det;
}
fn s2d_localPosition() -> vec2<f32> { return s2d_to_local(s2d_at); }
fn s2d_screenUv() -> vec2<f32> { return s2d_at / s2d_frame.logical; }

fn s2d_light_of(code: f32) -> f32 { return linear_rgb(vec3<f32>(code)).x; }
fn s2d_code_of(light: f32) -> f32 { return display_rgb(vec3<f32>(light)).x; }
// A page mixes codes and a player light, so a player gives what covers a part of its ground the opacity with which it
// looks as in a page, over a ground that is taken to be the darker the brighter the colour is: `opacityInLight` in
// `runtime-sdk/project/wing-glow.mjs`. `mean` is that of the three codes.
fn s2d_light_alpha(mean: f32, alpha: f32) -> f32 {
    let under = 0.6 - 0.3 * mean;
    let begin = s2d_light_of(under);
    let span = s2d_light_of(mean) - begin;
    if (abs(span) < 0.001) { return alpha; }
    return saturate((s2d_light_of(mean * alpha + under * (1.0 - alpha)) - begin) / span);
}
// The other way: the opacity of a page. Pages of pictures have those of `s2d_light_alpha` for one of sixteen means.
fn s2d_page_alpha(codes: vec3<f32>, alpha: f32) -> f32 {
    if (alpha <= 0.0 || alpha >= 1.0) { return alpha; }
    let sum = floor(codes.r * 255.0 + 0.5) + floor(codes.g * 255.0 + 0.5) + floor(codes.b * 255.0 + 0.5);
    let mean = floor((sum + 25.0) / 51.0) / 15.0;
    let under = 0.6 - 0.3 * mean;
    let begin = s2d_light_of(under);
    let span = s2d_light_of(mean) - begin;
    if (abs(span) < 0.001) { return alpha; }
    return saturate((s2d_code_of(begin + span * alpha) - under) / (mean - under));
}

// Straight codes with alpha in the kind that the function has.
fn s2d_given(color: vec4<f32>) -> vec4<f32> {
    return select(color, vec4<f32>(color.rgb * color.a, color.a), S2D_PREMULTIPLIED);
}
// One texel of a page or a plane, which holds linear light, straight or premultiplied: what to mix for a smooth read.
fn s2d_mixable(texel: vec4<f32>, straight: bool, codes: bool, soft: bool) -> vec4<f32> {
    if (texel.a <= 0.0) { return vec4<f32>(0.0); }
    let code = saturate(display_rgb(select(texel.rgb / texel.a, texel.rgb, straight)));
    let alpha = select(texel.a, s2d_page_alpha(code, texel.a), soft);
    return vec4<f32>(select(linear_rgb(code), code, codes) * alpha, alpha);
}
// What was mixed, as straight codes.
fn s2d_mixed(value: vec4<f32>, codes: bool) -> vec4<f32> {
    if (value.a <= 0.0) { return vec4<f32>(0.0); }
    let color = saturate(value.rgb / value.a);
    return vec4<f32>(select(display_rgb(color), color, codes), saturate(value.a));
}
fn s2d_blend(a: vec4<f32>, b: vec4<f32>, c: vec4<f32>, d: vec4<f32>, w: vec2<f32>) -> vec4<f32> {
    return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
// Outside of a picture there is nothing. What lies on its edge may be a little beside it by the rounding of its corners.
fn s2d_outside(uv: vec2<f32>) -> bool {
    return any(uv < vec2<f32>(-1.0 / 65536.0)) || any(uv > vec2<f32>(1.0 + 1.0 / 65536.0));
}

// A texel of the picture of a draw, by its place in the logical picture: see `project_tap` in project.wgsl.
fn s2d_draw_tap(start: vec2<i32>, lo: vec2<i32>, end: vec2<i32>, codes: bool) -> vec4<f32> {
    var at = start;
    if (s2d_turn >= 0) {
        let local = clamp(at, vec2<i32>(0), s2d_trim.xy - vec2<i32>(1)) - s2d_trim.zw;
        let packed_size = end - lo;
        let extent = select(packed_size, packed_size.yx, (s2d_turn & 1) != 0);
        if (any(local < vec2<i32>(0)) || any(local >= extent)) { return vec4<f32>(0.0); }
        if (s2d_turn == 1) {
            at = vec2<i32>(extent.y - 1 - local.y, local.x);
        } else if (s2d_turn == 2) {
            at = extent - vec2<i32>(1) - local;
        } else if (s2d_turn == 3) {
            at = vec2<i32>(local.y, extent.x - 1 - local.x);
        } else {
            at = local;
        }
        at = at + lo;
    } else {
        at = clamp(at + lo, lo, end - vec2<i32>(1));
    }
    return s2d_mixable(textureLoad(s2d_page, at, 0), true, codes, (s2d_frame.flags & S2D_SOFT_PICTURE) != 0u);
}
fn s2d_draw_size() -> vec2<f32> {
    if (s2d_turn >= 0) { return vec2<f32>(s2d_trim.xy); }
    return (s2d_region.zw - s2d_region.xy) * vec2<f32>(textureDimensions(s2d_page));
}
fn s2d_draw_picture(uv: vec2<f32>) -> vec4<f32> {
    if (s2d_outside(uv)) { return vec4<f32>(0.0); }
    let size = vec2<f32>(textureDimensions(s2d_page));
    let lo = round_up_half(s2d_region.xy * size);
    let end = round_up_half(s2d_region.zw * size);
    let q = saturate(uv) * s2d_draw_size();
    let codes = (s2d_frame.flags & S2D_CODES) != 0u;
    var value: vec4<f32>;
    if ((s2d_frame.flags & S2D_LINEAR) != 0u) {
        let p = q - 0.5;
        let at = vec2<i32>(floor(p));
        value = s2d_blend(s2d_draw_tap(at, lo, end, codes), s2d_draw_tap(at + vec2<i32>(1, 0), lo, end, codes),
            s2d_draw_tap(at + vec2<i32>(0, 1), lo, end, codes), s2d_draw_tap(at + vec2<i32>(1, 1), lo, end, codes), fract(p));
    } else {
        value = s2d_draw_tap(vec2<i32>(floor(q)), lo, end, codes);
    }
    var color = s2d_mixed(value, codes);
    if (!S2D_TINTS && (any(s2d_light.rgb != vec3<f32>(1.0)) || any(s2d_dark != vec3<f32>(0.0)))) {
        let p = linear_rgb(color.rgb);
        color = vec4<f32>(saturate(display_rgb(p * s2d_light.rgb + (vec3<f32>(1.0) - p) * s2d_dark)), color.a);
    }
    return color;
}

// The picture of a filter is the plane of the group. Its texels are always mixed by their codes. Beyond the stage there is
// nothing of it.
fn s2d_plane_tap(at: vec2<i32>) -> vec4<f32> {
    if (any(at < vec2<i32>(0)) || any(at >= vec2<i32>(textureDimensions(s2d_page)))) { return vec4<f32>(0.0); }
    return s2d_mixable(textureLoad(s2d_page, at, 0), false, true, (s2d_frame.flags & S2D_SOFT_PICTURE) != 0u);
}
fn s2d_plane_picture(uv: vec2<f32>) -> vec4<f32> {
    if (s2d_outside(uv)) { return vec4<f32>(0.0); }
    let p = (s2d_frame.bounds.xy + uv * s2d_frame.bounds.zw) * s2d_frame.physical / s2d_frame.logical - 0.5;
    // A pixel that reads its own texel reads no other, whatever is left of its uv by the way here.
    let near = floor(p + 0.5);
    let q = select(p, near, abs(p - near) < vec2<f32>(1.0 / 256.0));
    let at = vec2<i32>(floor(q));
    return s2d_mixed(s2d_blend(s2d_plane_tap(at), s2d_plane_tap(at + vec2<i32>(1, 0)), s2d_plane_tap(at + vec2<i32>(0, 1)),
        s2d_plane_tap(at + vec2<i32>(1, 1)), q - floor(q)), true);
}
fn s2d_source(uv: vec2<f32>) -> vec4<f32> {
    if (S2D_FILTERS) { return s2d_given(s2d_plane_picture(uv)); }
    return s2d_given(s2d_draw_picture(uv));
}
fn s2d_pixelSize() -> vec2<f32> {
    if (S2D_FILTERS) { return s2d_frame.logical / s2d_frame.physical / s2d_frame.bounds.zw; }
    return 1.0 / s2d_draw_size();
}
// For a source of an Egret 5 filter: the codes of the tint and the opacity of the object, multiplied.
fn s2d_tint() -> vec4<f32> { return vec4<f32>(saturate(display_rgb(s2d_light.rgb)) * s2d_light.a, s2d_light.a); }

// What is drawn already, 0 to 1 over the canvas.
fn s2d_canvas_tap(at: vec2<i32>) -> vec4<f32> {
    return s2d_mixable(textureLoad(s2d_canvas, clamp(at, vec2<i32>(0), vec2<i32>(textureDimensions(s2d_canvas)) - 1), 0), false, true, false);
}
fn s2d_screen(uv: vec2<f32>) -> vec4<f32> {
    let p = uv * vec2<f32>(textureDimensions(s2d_canvas)) - 0.5;
    let near = floor(p + 0.5);
    let q = select(p, near, abs(p - near) < vec2<f32>(1.0 / 256.0));
    let at = vec2<i32>(floor(q));
    return s2d_given(s2d_mixed(s2d_blend(s2d_canvas_tap(at), s2d_canvas_tap(at + vec2<i32>(1, 0)), s2d_canvas_tap(at + vec2<i32>(0, 1)),
        s2d_canvas_tap(at + vec2<i32>(1, 1)), q - floor(q)), true));
}

fn s2d_has(all: u32, which: i32) -> bool { return ((all >> u32(which)) & 1u) != 0u; }
// An extra picture. One of data gives its bytes as they are. The smooth reads of a coloured one are mixed as light.
fn s2d_extra_tap(which: i32, at: vec2<i32>, size: vec2<i32>) -> vec4<f32> {
    let place = select(clamp(at, vec2<i32>(0), size - 1), ((at % size) + size) % size, s2d_has(S2D_REPEAT, which));
    var texel: vec4<f32>;
    switch (which) {
        case 0: { texel = textureLoad(s2d_extra0, place, 0); }
        case 1: { texel = textureLoad(s2d_extra1, place, 0); }
        case 2: { texel = textureLoad(s2d_extra2, place, 0); }
        default: { texel = textureLoad(s2d_extra3, place, 0); }
    }
    if (s2d_has(S2D_DATA, which)) { return vec4<f32>(floor(saturate(display_rgb(texel.rgb)) * 255.0 + 0.5) / 255.0, texel.a); }
    return s2d_mixable(texel, true, false, false);
}
fn s2d_extra(which: i32, size: vec2<i32>, uv: vec2<f32>) -> vec4<f32> {
    let q = uv * vec2<f32>(size);
    var value: vec4<f32>;
    if (s2d_has(S2D_SMOOTH, which)) {
        let p = q - 0.5;
        let at = vec2<i32>(floor(p));
        value = s2d_blend(s2d_extra_tap(which, at, size), s2d_extra_tap(which, at + vec2<i32>(1, 0), size),
            s2d_extra_tap(which, at + vec2<i32>(0, 1), size), s2d_extra_tap(which, at + vec2<i32>(1, 1), size), fract(p));
    } else {
        value = s2d_extra_tap(which, vec2<i32>(floor(q)), size);
    }
    if (s2d_has(S2D_DATA, which)) { return value; }
    return s2d_given(s2d_mixed(value, false));
}
fn s2d_texture0(uv: vec2<f32>) -> vec4<f32> { return s2d_extra(0, vec2<i32>(textureDimensions(s2d_extra0)), uv); }
fn s2d_texture1(uv: vec2<f32>) -> vec4<f32> { return s2d_extra(1, vec2<i32>(textureDimensions(s2d_extra1)), uv); }
fn s2d_texture2(uv: vec2<f32>) -> vec4<f32> { return s2d_extra(2, vec2<i32>(textureDimensions(s2d_extra2)), uv); }
fn s2d_texture3(uv: vec2<f32>) -> vec4<f32> { return s2d_extra(3, vec2<i32>(textureDimensions(s2d_extra3)), uv); }

// The result of a function as light that is multiplied by its alpha. `opacity` is that of the object.
fn s2d_shown(result: vec4<f32>, opacity: f32) -> vec4<f32> {
    let alpha = saturate(result.a);
    var code = saturate(result.rgb);
    var more = vec3<f32>(0.0);
    if (S2D_PREMULTIPLIED) {
        // What such a source has beyond its alpha is light that is added.
        more = linear_rgb(saturate(max(result.rgb, vec3<f32>(0.0)) - alpha)) * opacity;
        code = select(vec3<f32>(0.0), saturate(result.rgb / max(alpha, 1.0 / 1048576.0)), alpha > 0.0);
    }
    var cover = alpha * opacity;
    if ((s2d_frame.flags & S2D_SOFT_RESULT) != 0u) { cover = s2d_light_alpha((code.r + code.g + code.b) / 3.0, cover); }
    return vec4<f32>(linear_rgb(code) * cover + more, cover);
}

struct S2DIn {
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) light: vec4<f32>,
    @location(3) dark: vec3<f32>,
    @location(4) row: u32,
    @location(5) region: vec4<f32>,
    @location(6) trim: vec4<i32>,
    @location(7) turn: i32,
};
struct S2DOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) light: vec4<f32>,
    @location(2) dark: vec3<f32>,
    @location(3) @interpolate(flat, either) place: vec2<i32>,
    @location(4) @interpolate(flat, either) region: vec4<f32>,
    @location(5) @interpolate(flat, either) trim: vec4<i32>,
};
// A vertex function moves a corner in the units of the node.
fn s2d_placed(at: vec2<f32>, uv: vec2<f32>) -> vec4<f32> {
    var p = at;
    s2d_at = at;
    if (S2D_MOVES) { p = s2d_to_stage(s2d_vertex(s2d_to_local(at), uv)); }
    p = p / s2d_frame.logical;
    return vec4<f32>(2.0 * p.x - 1.0, 1.0 - 2.0 * p.y, 0.0, 1.0);
}
@vertex
fn s2d_draw_vertex(v: S2DIn) -> S2DOut {
    s2d_row = v.row;
    return S2DOut(s2d_placed(v.position, v.uv), v.uv, v.light, v.dark, vec2<i32>(i32(v.row), v.turn), v.region, v.trim);
}
@fragment
fn s2d_draw_fragment(in: S2DOut) -> @location(0) vec4<f32> {
    if (clips.count != 0u && !inside_affine_clips(in.position.xy)) { discard; }
    s2d_at = in.position.xy * s2d_frame.logical / s2d_frame.physical;
    s2d_row = u32(in.place.x);
    s2d_turn = in.place.y;
    s2d_light = in.light;
    s2d_dark = in.dark;
    s2d_region = in.region;
    s2d_trim = in.trim;
    return s2d_shown(s2d_fragment(s2d_source(in.uv), in.uv), select(in.light.a, 1.0, S2D_TINTS));
}

struct S2DFilterOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};
// Two triangles for each cell of the box of a filter.
@vertex
fn s2d_filter_vertex(@builtin(vertex_index) index: u32) -> S2DFilterOut {
    let cell = index / 6u;
    // Its corners in the order 0 1 2, 2 1 3, where bit 0 is to the right and bit 1 down.
    let turn = index % 6u;
    var which = turn;
    if (turn == 3u) { which = 2u; } else if (turn == 4u) { which = 1u; } else if (turn == 5u) { which = 3u; }
    let corner = vec2<u32>(which & 1u, which >> 1u);
    let uv = vec2<f32>(vec2<u32>(cell % s2d_frame.columns, cell / s2d_frame.columns) + corner) / vec2<f32>(vec2<u32>(s2d_frame.columns, s2d_frame.rows));
    s2d_row = s2d_frame.row;
    return S2DFilterOut(s2d_placed(s2d_frame.bounds.xy + uv * s2d_frame.bounds.zw, uv), uv);
}
@fragment
fn s2d_filter_fragment(in: S2DFilterOut) -> @location(0) vec4<f32> {
    s2d_at = in.position.xy * s2d_frame.logical / s2d_frame.physical;
    s2d_row = s2d_frame.row;
    s2d_light = vec4<f32>(1.0);
    return s2d_shown(s2d_fragment(s2d_source(in.uv), in.uv), 1.0);
}
