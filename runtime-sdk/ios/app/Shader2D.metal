// SPDX-License-Identifier: Apache-2.0
// The template around the functions of a custom 2D shader, in Metal. Its rules, and why they are so, are written in
// runtime-sdk/desktop/host/src/shaders/custom.wgsl, which the players of all systems follow: whoever changes a rule
// there changes it here.
//
// The player puts in front of this file the constants of the program: S2D_HEAD (2 where a row begins with the matrix of
// the node, or 0), S2D_PREMULTIPLIED, S2D_TINTS, S2D_MOVES, S2D_FILTERS, and S2D_DATA, S2D_REPEAT and S2D_SMOOTH with a
// bit for each extra picture. The text of the functions goes into the struct below, because Metal has no variables of a
// module: what the functions read are members of it.
#include <metal_stdlib>
using namespace metal;

struct S2DFrame {
    // The size of the stage in its own units and in pixels.
    float2 logical, physical;
    float time;
    // S2D_LINEAR and the flags of the use of the program.
    uint flags;
    // The row of a filter in the window that is bound. A draw has it at its vertices.
    uint row, pad;
    // What the uv of a filter run over, in units of the stage: left, top, width, height.
    float4 bounds;
};
constant uint S2D_CODES = 1, S2D_SOFT_PICTURE = 2, S2D_SOFT_RESULT = 4, S2D_LINEAR = 16;
struct S2DVertex {
    packed_float2 position, uv;
    packed_float4 light;
    packed_float3 dark;
    uint row;
    packed_float4 region;
    packed_int4 trim;
    int turn;
};
// As in Quad.metal.
struct S2DClip { float inverse[6], rect[4]; };
struct S2DClips { uint count; float logicalScale[2]; S2DClip clips[8]; };
static bool s2d_inside(float2 pixel, constant S2DClips &all) {
    float2 stage = pixel * float2(all.logicalScale[0], all.logicalScale[1]);
    for (uint i = 0; i < all.count && i < 8; i++) {
        constant S2DClip &clip = all.clips[i];
        float2 local = float2(clip.inverse[0]*stage.x + clip.inverse[2]*stage.y + clip.inverse[4],
                              clip.inverse[1]*stage.x + clip.inverse[3]*stage.y + clip.inverse[5]) - float2(clip.rect[0], clip.rect[1]);
        if (!metal::all(local >= 0.0f) || !metal::all(local < float2(clip.rect[2], clip.rect[3]))) return false;
    }
    return true;
}
static float3 s2d_linear(float3 code) { return select(code / 12.92f, pow((code + 0.055f) / 1.055f, float3(2.4f)), code > 0.04045f); }
static float3 s2d_display(float3 light) { return select(12.92f * light, 1.055f * pow(light, float3(1.0f / 2.4f)) - 0.055f, light > 0.0031308f); }
static float s2d_linear(float code) { return s2d_linear(float3(code)).x; }
static float s2d_display(float light) { return s2d_display(float3(light)).x; }

// A page mixes codes and a player light: the opacity with which a cover looks as in a page. `mean` is that of the codes.
static float s2d_light_alpha(float mean, float alpha) {
    float under = 0.6f - 0.3f * mean, begin = s2d_linear(under), span = s2d_linear(mean) - begin;
    if (abs(span) < 0.001f) return alpha;
    return saturate((s2d_linear(mean * alpha + under * (1.0f - alpha)) - begin) / span);
}
// The other way: the opacity of a page. Pages of pictures have those of `s2d_light_alpha` for one of sixteen means.
static float s2d_page_alpha(float3 codes, float alpha) {
    if (alpha <= 0.0f || alpha >= 1.0f) return alpha;
    float3 bytes = floor(codes * 255.0f + 0.5f);
    float mean = floor((bytes.r + bytes.g + bytes.b + 25.0f) / 51.0f) / 15.0f;
    float under = 0.6f - 0.3f * mean, begin = s2d_linear(under), span = s2d_linear(mean) - begin;
    if (abs(span) < 0.001f) return alpha;
    return saturate((s2d_display(begin + span * alpha) - under) / (mean - under));
}
// Straight codes with alpha in the kind that the function has.
static float4 s2d_given(float4 color) { return S2D_PREMULTIPLIED ? float4(color.rgb * color.a, color.a) : color; }
// One texel of a page or a plane, which holds linear light, straight or premultiplied: what to mix for a smooth read.
static float4 s2d_mixable(float4 texel, bool straight, bool codes, bool soft) {
    if (texel.a <= 0.0f) return float4(0.0f);
    float3 code = saturate(s2d_display(straight ? texel.rgb : texel.rgb / texel.a));
    float alpha = soft ? s2d_page_alpha(code, texel.a) : texel.a;
    return float4((codes ? code : s2d_linear(code)) * alpha, alpha);
}
// What was mixed, as straight codes.
static float4 s2d_mixed(float4 value, bool codes) {
    if (value.a <= 0.0f) return float4(0.0f);
    float3 color = saturate(value.rgb / value.a);
    return float4(codes ? color : s2d_display(color), saturate(value.a));
}
static float4 s2d_blend(float4 a, float4 b, float4 c, float4 d, float2 w) { return mix(mix(a, b, w.x), mix(c, d, w.x), w.y); }
// Outside of a picture there is nothing. What lies on its edge may be a little beside it by the rounding of its corners.
static bool s2d_outside(float2 uv) { return any(uv < -1.0f / 65536.0f) || any(uv > 1.0f + 1.0f / 65536.0f); }
// A pixel that reads its own texel reads no other, whatever is left of its uv by the way here.
static float2 s2d_near(float2 p) {
    float2 near = floor(p + 0.5f);
    return select(p, near, abs(p - near) < 1.0f / 256.0f);
}
static bool s2d_has(uint all, int which) { return ((all >> uint(which)) & 1u) != 0; }

typedef texture2d<float, access::read> S2DPicture;
static int2 s2d_size(S2DPicture picture) { return int2(picture.get_width(), picture.get_height()); }

struct S2DProgram {
    constant S2DFrame *frame;
    constant float4 *rows;
    // The page of a draw or the plane of a filter, the extra pictures, and what is drawn already.
    S2DPicture page, extra0, extra1, extra2, extra3, canvas;
    float2 at;
    uint first;
    float4 light, region;
    float3 dark;
    int4 trim;
    int turn;

    float4 s2d_param(int slot) { return rows[first + S2D_HEAD + uint(slot)]; }
    float s2d_time() { return frame->time; }
    // From units of the stage to those of the node, whose matrix stands before the parameters: a b c d, tx ty 0 0.
    float2 s2d_to_local(float2 place) {
        float4 m = rows[first];
        return float2(m.x * place.x + m.z * place.y, m.y * place.x + m.w * place.y) + rows[first + 1].xy;
    }
    float2 s2d_to_stage(float2 local) {
        float4 m = rows[first];
        float2 p = local - rows[first + 1].xy;
        return float2(m.w * p.x - m.z * p.y, m.x * p.y - m.y * p.x) / (m.x * m.w - m.y * m.z);
    }
    float2 s2d_localPosition() { return s2d_to_local(at); }
    float2 s2d_screenUv() { return at / frame->logical; }

    // A texel of the picture of a draw, by its place in the logical picture: see `projectTap` in Quad.metal.
    float4 s2d_draw_tap(int2 place, int2 lo, int2 end, bool codes) {
        if (turn >= 0) {
            int2 local = clamp(place, int2(0), trim.xy - 1) - trim.zw, extent = end - lo;
            if (turn & 1) extent = extent.yx;
            if (any(local < 0) || any(local >= extent)) return float4(0.0f);
            if (turn == 1) place = int2(extent.y - 1 - local.y, local.x);
            else if (turn == 2) place = extent - 1 - local;
            else if (turn == 3) place = int2(local.y, extent.x - 1 - local.x);
            else place = local;
            place += lo;
        } else place = clamp(place + lo, lo, end - 1);
        return s2d_mixable(page.read(uint2(place)), true, codes, (frame->flags & S2D_SOFT_PICTURE) != 0);
    }
    float2 s2d_draw_size() { return turn >= 0 ? float2(trim.xy) : (region.zw - region.xy) * float2(s2d_size(page)); }
    float4 s2d_draw_picture(float2 uv) {
        // Beyond its picture a source of Egret 5 reads the last texels of it.
        if (!S2D_TINTS && s2d_outside(uv)) return float4(0.0f);
        float2 size = float2(s2d_size(page)), q = saturate(uv) * s2d_draw_size();
        int2 lo = int2(round(region.xy * size)), end = int2(round(region.zw * size));
        bool codes = (frame->flags & S2D_CODES) != 0;
        float4 value;
        if (frame->flags & S2D_LINEAR) {
            float2 p = q - 0.5f;
            int2 from = int2(floor(p));
            value = s2d_blend(s2d_draw_tap(from, lo, end, codes), s2d_draw_tap(from + int2(1, 0), lo, end, codes),
                s2d_draw_tap(from + int2(0, 1), lo, end, codes), s2d_draw_tap(from + 1, lo, end, codes), p - floor(p));
        } else value = s2d_draw_tap(int2(floor(q)), lo, end, codes);
        float4 color = s2d_mixed(value, codes);
        if (!S2D_TINTS && (any(light.rgb != 1.0f) || any(dark != 0.0f))) {
            float3 p = s2d_linear(color.rgb);
            color.rgb = saturate(s2d_display(p * light.rgb + (1.0f - p) * dark));
        }
        return color;
    }
    // The picture of a filter is the plane of the group. Its texels are always mixed by their codes. Beyond the stage
    // there is nothing of it.
    float4 s2d_plane_tap(int2 place) {
        if (any(place < 0) || any(place >= s2d_size(page))) return float4(0.0f);
        return s2d_mixable(page.read(uint2(place)), false, true, (frame->flags & S2D_SOFT_PICTURE) != 0);
    }
    float4 s2d_plane_picture(float2 uv) {
        if (S2D_TINTS) {
            float2 edge = min(0.5f * s2d_pixelSize(), 0.5f);
            uv = clamp(uv, edge, 1.0f - edge);
        } else if (s2d_outside(uv)) return float4(0.0f);
        float2 q = s2d_near((frame->bounds.xy + uv * frame->bounds.zw) * frame->physical / frame->logical - 0.5f);
        int2 from = int2(floor(q));
        return s2d_mixed(s2d_blend(s2d_plane_tap(from), s2d_plane_tap(from + int2(1, 0)), s2d_plane_tap(from + int2(0, 1)),
            s2d_plane_tap(from + 1), q - floor(q)), true);
    }
    float4 s2d_source(float2 uv) { return s2d_given(S2D_FILTERS ? s2d_plane_picture(uv) : s2d_draw_picture(uv)); }
    float2 s2d_pixelSize() {
        return S2D_FILTERS ? frame->logical / frame->physical / frame->bounds.zw : 1.0f / s2d_draw_size();
    }
    // For a source of an Egret 5 filter: the codes of the tint and the opacity of the object, multiplied.
    float4 s2d_tint() { return float4(saturate(s2d_display(light.rgb)) * light.a, light.a); }

    // What is drawn already, 0 to 1 over the canvas.
    float4 s2d_canvas_tap(int2 place) {
        return s2d_mixable(canvas.read(uint2(clamp(place, int2(0), s2d_size(canvas) - 1))), false, true, false);
    }
    float4 s2d_screen(float2 uv) {
        float2 q = s2d_near(uv * float2(s2d_size(canvas)) - 0.5f);
        int2 from = int2(floor(q));
        return s2d_given(s2d_mixed(s2d_blend(s2d_canvas_tap(from), s2d_canvas_tap(from + int2(1, 0)),
            s2d_canvas_tap(from + int2(0, 1)), s2d_canvas_tap(from + 1), q - floor(q)), true));
    }

    // An extra picture. One of data gives its bytes as they are. The smooth reads of a coloured one are mixed as light.
    float4 s2d_extra_tap(S2DPicture picture, int which, int2 place, int2 size) {
        place = s2d_has(S2D_REPEAT, which) ? ((place % size) + size) % size : clamp(place, int2(0), size - 1);
        float4 texel = picture.read(uint2(place));
        if (s2d_has(S2D_DATA, which)) return float4(floor(saturate(s2d_display(texel.rgb)) * 255.0f + 0.5f) / 255.0f, texel.a);
        return s2d_mixable(texel, true, false, false);
    }
    float4 s2d_extra(S2DPicture picture, int which, float2 uv) {
        int2 size = s2d_size(picture);
        float2 q = uv * float2(size);
        float4 value;
        if (s2d_has(S2D_SMOOTH, which)) {
            float2 p = q - 0.5f;
            int2 from = int2(floor(p));
            value = s2d_blend(s2d_extra_tap(picture, which, from, size), s2d_extra_tap(picture, which, from + int2(1, 0), size),
                s2d_extra_tap(picture, which, from + int2(0, 1), size), s2d_extra_tap(picture, which, from + 1, size), p - floor(p));
        } else value = s2d_extra_tap(picture, which, int2(floor(q)), size);
        return s2d_has(S2D_DATA, which) ? value : s2d_given(s2d_mixed(value, false));
    }
    float4 s2d_texture0(float2 uv) { return s2d_extra(extra0, 0, uv); }
    float4 s2d_texture1(float2 uv) { return s2d_extra(extra1, 1, uv); }
    float4 s2d_texture2(float2 uv) { return s2d_extra(extra2, 2, uv); }
    float4 s2d_texture3(float2 uv) { return s2d_extra(extra3, 3, uv); }

    // The result of a function as light that is multiplied by its alpha. `opacity` is that of the object.
    float4 s2d_shown(float4 result, float opacity) {
        float alpha = saturate(result.a);
        float3 code = saturate(result.rgb), more = float3(0.0f);
        if (S2D_PREMULTIPLIED) {
            // What such a source has beyond its alpha is light that is added.
            more = s2d_linear(saturate(max(result.rgb, 0.0f) - alpha)) * opacity;
            code = alpha > 0.0f ? saturate(result.rgb / max(alpha, 1.0f / 1048576.0f)) : float3(0.0f);
        }
        float cover = alpha * opacity;
        if (frame->flags & S2D_SOFT_RESULT) cover = s2d_light_alpha((code.r + code.g + code.b) / 3.0f, cover);
        return float4(s2d_linear(code) * cover + more, cover);
    }

/* EGRET_SHADER_2D_FUNCTIONS */
};

struct S2DOut {
    float4 position [[position]];
    float2 uv;
    float4 light;
    float3 dark;
    int2 place [[flat]];
    float4 region [[flat]];
    int4 trim [[flat]];
};
vertex S2DOut s2dDrawVertex(uint id [[vertex_id]], const device S2DVertex *vertices [[buffer(0)]],
                            constant S2DFrame &frame [[buffer(1)]], constant float4 *rows [[buffer(2)]], S2DPicture page [[texture(0)]]) {
    S2DVertex v = vertices[id];
    float2 p = v.position;
#if S2D_MOVES
    // A vertex function moves a corner in the units of the node.
    S2DProgram program;
    program.frame = &frame; program.rows = rows; program.page = page;
    program.at = p; program.first = v.row; program.region = v.region; program.trim = v.trim; program.turn = v.turn;
    p = program.s2d_to_stage(program.s2d_vertex(program.s2d_to_local(p), v.uv));
#endif
    p /= frame.logical;
    return {float4(2.0f * p.x - 1.0f, 1.0f - 2.0f * p.y, 0.0f, 1.0f), v.uv, v.light, v.dark, int2(int(v.row), v.turn), v.region, v.trim};
}
fragment float4 s2dDrawFragment(S2DOut in [[stage_in]], constant S2DFrame &frame [[buffer(1)]], constant float4 *rows [[buffer(2)]],
    constant S2DClips &clips [[buffer(3)]], S2DPicture page [[texture(0)]], S2DPicture extra0 [[texture(1)]], S2DPicture extra1 [[texture(2)]],
    S2DPicture extra2 [[texture(3)]], S2DPicture extra3 [[texture(4)]], S2DPicture canvas [[texture(5)]]) {
    if (!s2d_inside(in.position.xy, clips)) discard_fragment();
    S2DProgram program;
    program.frame = &frame; program.rows = rows; program.page = page; program.canvas = canvas;
    program.extra0 = extra0; program.extra1 = extra1; program.extra2 = extra2; program.extra3 = extra3;
    program.at = in.position.xy * frame.logical / frame.physical;
    program.first = uint(in.place.x); program.turn = in.place.y;
    program.light = in.light; program.dark = in.dark; program.region = in.region; program.trim = in.trim;
    return program.s2d_shown(program.s2d_fragment(program.s2d_source(in.uv), in.uv), S2D_TINTS ? 1.0f : in.light.a);
}

struct S2DFilterOut { float4 position [[position]]; float2 uv; };
// The box of a filter as two triangles. A filter has no vertex function.
vertex S2DFilterOut s2dFilterVertex(uint id [[vertex_id]], constant S2DFrame &frame [[buffer(1)]]) {
    float2 uv = float2(id == 1 || id > 3 ? 1.0f : 0.0f, id == 2 || id == 3 || id == 5 ? 1.0f : 0.0f);
    float2 p = (frame.bounds.xy + uv * frame.bounds.zw) / frame.logical;
    return {float4(2.0f * p.x - 1.0f, 1.0f - 2.0f * p.y, 0.0f, 1.0f), uv};
}
fragment float4 s2dFilterFragment(S2DFilterOut in [[stage_in]], constant S2DFrame &frame [[buffer(1)]], constant float4 *rows [[buffer(2)]],
    S2DPicture page [[texture(0)]], S2DPicture extra0 [[texture(1)]], S2DPicture extra1 [[texture(2)]],
    S2DPicture extra2 [[texture(3)]], S2DPicture extra3 [[texture(4)]], S2DPicture canvas [[texture(5)]]) {
    S2DProgram program;
    program.frame = &frame; program.rows = rows; program.page = page; program.canvas = canvas;
    program.extra0 = extra0; program.extra1 = extra1; program.extra2 = extra2; program.extra3 = extra3;
    program.at = in.position.xy * frame.logical / frame.physical;
    program.first = frame.row; program.light = float4(1.0f); program.dark = float3(0.0f);
    return program.s2d_shown(program.s2d_fragment(program.s2d_source(in.uv), in.uv), 1.0f);
}
