// SPDX-License-Identifier: Apache-2.0
// The template around the functions of a custom 2D shader for the GLES renderer. Its rules of colours, tints and
// opacities are those of runtime-sdk/desktop/host/src/shaders/custom.wgsl, which explains them; a change there is a change
// here. Two things differ. A page of this renderer has light that is multiplied by its alpha, stored as sRGB codes. And the
// rows of a plane begin at the bottom, so every read of one turns the row round.
//
// The host puts the function of the author in front, with prototypes of what it calls, and defines
//   S2D_HEAD (2 where a row begins with the matrix of the node, or 0), S2D_PREMULTIPLIED, S2D_TINTS (the source applies its
//   tint), S2D_FILTERS (it is a filter), S2D_MOVES (it has a vertex function), S2D_VERTEX for the vertex stage,
//   S2D_ROWS where it has parameters or a matrix, and S2D_USES_... for each bridge function that it calls.
// Drivers of phones are slow with long programs, and one died of them, so what a program does not call is not in it and the
// four taps of a smooth read are one loop with the read itself in it.

uniform vec2 s2d_logical;
uniform vec2 s2d_physical;
uniform float s2d_clock;
// What the uv of a filter run over, in units of the stage: left, top, width, height.
uniform vec4 s2d_bounds;
// The flags of the use of the program, and S2D_LINEAR.
uniform int s2d_flags;
#define S2D_CODES 1
#define S2D_SOFT_PICTURE 2
#define S2D_SOFT_RESULT 4
#define S2D_LINEAR 16

// The codes of a texel of a page. A page may give light, and then the sampler that the host binds gives its codes, which
// `texelFetch` would not ask.
#ifdef S2D_LIGHT_PAGES
#define S2D_TEXEL(image, at, size) textureLod(image, (vec2(at) + 0.5) / vec2(size), 0.0)
#else
#define S2D_TEXEL(image, at, size) texelFetch(image, at, 0)
#endif

#ifdef S2D_VERTEX
#ifndef S2D_FILTERS
layout(location=0) in vec2 inPosition;
layout(location=1) in vec2 inUv;
layout(location=2) in vec4 inLight;
layout(location=3) in vec3 inDark;
layout(location=4) in int inRow;
layout(location=5) in vec4 inRegion;
layout(location=6) in ivec4 inTrim;
layout(location=7) in int inTurn;
#define S2D_SLOT inRow
#define S2D_REGION inRegion
#define S2D_TRIM inTrim
#define S2D_TURN inTurn
out vec4 s2d_light;
out vec3 s2d_dark;
flat out ivec2 s2d_place;
flat out vec4 s2d_region;
flat out ivec4 s2d_trim;
#endif
out vec2 s2d_uv;
#else
#ifdef S2D_FILTERS
uniform int s2d_filterRow;
#define S2D_SLOT s2d_filterRow
#else
in vec4 s2d_light;
in vec3 s2d_dark;
flat in ivec2 s2d_place;
flat in vec4 s2d_region;
flat in ivec4 s2d_trim;
#define S2D_SLOT s2d_place.x
#define S2D_REGION s2d_region
#define S2D_TRIM s2d_trim
#define S2D_TURN s2d_place.y
#endif
in vec2 s2d_uv;
out vec4 s2d_pixel;
#endif

#ifdef S2D_ROWS
// A window of 16 KiB, which every GLES 3 device binds.
layout(std140) uniform S2DRows { vec4 s2d_rows[1024]; };
#endif
#ifdef S2D_USES_PARAM
vec4 s2d_param(int slot) { return s2d_rows[S2D_SLOT + S2D_HEAD + slot]; }
#endif
#ifdef S2D_USES_TIME
float s2d_time() { return s2d_clock; }
#endif
// The vertices of a filter have no row, and ask for no place.
#if S2D_HEAD == 2 && defined(S2D_SLOT)
// From units of the stage to those of the node, whose matrix stands before the parameters: a b c d, tx ty 0 0.
vec2 s2d_to_local(vec2 at) {
    vec4 m = s2d_rows[S2D_SLOT];
    return vec2(m.x * at.x + m.z * at.y, m.y * at.x + m.w * at.y) + s2d_rows[S2D_SLOT + 1].xy;
}
#endif
#if defined(S2D_USES_PIXELSIZE) || (!defined(S2D_VERTEX) && !defined(S2D_FILTERS))
uniform highp sampler2D s2d_page;
#endif
#if !defined(S2D_FILTERS) && (defined(S2D_USES_PIXELSIZE) || !defined(S2D_VERTEX))
vec2 s2d_draw_size() {
    return S2D_TURN >= 0 ? vec2(S2D_TRIM.xy) : (S2D_REGION.zw - S2D_REGION.xy) * vec2(textureSize(s2d_page, 0));
}
#endif
#ifdef S2D_USES_PIXELSIZE
vec2 s2d_pixelSize() {
#ifdef S2D_FILTERS
    return s2d_logical / s2d_physical / s2d_bounds.zw;
#else
    return 1.0 / s2d_draw_size();
#endif
}
#endif

#ifdef S2D_VERTEX

#ifdef S2D_MOVES
vec2 s2d_to_stage(vec2 local) {
    vec4 m = s2d_rows[S2D_SLOT];
    vec2 p = local - s2d_rows[S2D_SLOT + 1].xy;
    return vec2(m.w * p.x - m.z * p.y, m.x * p.y - m.y * p.x) / (m.x * m.w - m.y * m.z);
}
#endif
void main() {
#ifdef S2D_FILTERS
    // The box of a filter as two triangles.
    s2d_uv = vec2(gl_VertexID == 1 || gl_VertexID > 3, gl_VertexID == 2 || gl_VertexID == 3 || gl_VertexID == 5);
    vec2 at = s2d_bounds.xy + s2d_uv * s2d_bounds.zw;
#else
    s2d_uv = inUv;
    s2d_light = inLight;
    s2d_dark = inDark;
    s2d_place = ivec2(inRow, inTurn);
    s2d_region = inRegion;
    s2d_trim = inTrim;
    vec2 at = inPosition;
#ifdef S2D_MOVES
    // A vertex function moves a corner in the units of the node.
    at = s2d_to_stage(s2d_vertex(s2d_to_local(at), inUv));
#endif
#endif
    at /= s2d_logical;
    gl_Position = vec4(2.0 * at.x - 1.0, 1.0 - 2.0 * at.y, 0.0, 1.0);
}

#else

vec2 s2d_here() { return vec2(gl_FragCoord.x, s2d_physical.y - gl_FragCoord.y) * s2d_logical / s2d_physical; }
#ifdef S2D_USES_LOCALPOSITION
vec2 s2d_localPosition() { return s2d_to_local(s2d_here()); }
#endif
#ifdef S2D_USES_SCREENUV
vec2 s2d_screenUv() { return s2d_here() / s2d_logical; }
#endif

vec3 s2d_lit(vec3 code) {
    return mix(code / 12.92, pow((code + 0.055) / 1.055, vec3(2.4)), greaterThan(code, vec3(0.04045)));
}
vec3 s2d_coded(vec3 light) {
    return mix(12.92 * light, 1.055 * pow(light, vec3(1.0 / 2.4)) - 0.055, greaterThan(light, vec3(0.0031308)));
}
// The opacity in light that looks as `alpha` does in a page, and the other way: see custom.wgsl.
float s2d_light_alpha(float mean, float alpha) {
    float under = 0.6 - 0.3 * mean;
    vec3 lit = s2d_lit(vec3(under, mean, mix(under, mean, alpha)));
    float span = lit.y - lit.x;
    return abs(span) < 0.001 ? alpha : clamp((lit.z - lit.x) / span, 0.0, 1.0);
}
float s2d_page_alpha(vec3 code, float alpha) {
    if (alpha >= 1.0) { return alpha; }
    vec3 bytes = floor(code * 255.0 + 0.5);
    float mean = floor((bytes.r + bytes.g + bytes.b + 25.0) / 51.0) / 15.0;
    float under = 0.6 - 0.3 * mean;
    vec3 lit = s2d_lit(vec3(under, mean, 0.0));
    float span = lit.y - lit.x;
    return abs(span) < 0.001 ? alpha : clamp((s2d_coded(vec3(lit.x + span * alpha)).x - under) / (mean - under), 0.0, 1.0);
}
// Straight codes with alpha in the kind that the function has.
vec4 s2d_given(vec4 color) {
#ifdef S2D_PREMULTIPLIED
    color.rgb *= color.a;
#endif
    return color;
}
// What was mixed, codes or light multiplied by alpha, as straight codes.
vec4 s2d_mixed(vec4 value, bool codes) {
    if (value.a <= 0.0) { return vec4(0.0); }
    vec3 color = clamp(value.rgb / value.a, 0.0, 1.0);
    return vec4(codes ? color : s2d_coded(color), min(value.a, 1.0));
}
// Outside of a picture there is nothing. What lies on its edge may be a little beside it by the rounding of its corners.
// A source of Egret 5 reads the last texels of its picture there.
bool s2d_outside(vec2 uv) {
    return any(lessThan(uv, vec2(-1.0 / 65536.0))) || any(greaterThan(uv, vec2(1.0 + 1.0 / 65536.0)));
}

#if defined(S2D_FILTERS) || defined(S2D_USES_SCREEN)
// Four texels of a plane mixed by their codes. Whatever reads its own texel reads no other.
#define S2D_PLANE_READ(plane, p, held, soft) \
    vec2 whole = floor(p + 0.5); \
    vec2 q = mix(p, whole, lessThan(abs(p - whole), vec2(1.0 / 256.0))); \
    ivec2 size = textureSize(plane, 0), first = ivec2(floor(q)); \
    vec2 weight = q - floor(q); \
    vec4 total = vec4(0.0); \
    for (int i = 0; i < 4; ++i) { \
        ivec2 offset = ivec2(i & 1, i >> 1), at = first + offset; \
        vec2 part = mix(1.0 - weight, weight, vec2(offset)); \
        float share = part.x * part.y; \
        if (share <= 0.0) { continue; } \
        ivec2 inside = clamp(at, ivec2(0), size - 1); \
        if (!held && at != inside) { continue; } \
        vec4 texel = texelFetch(plane, ivec2(inside.x, size.y - 1 - inside.y), 0); \
        if (texel.a <= 0.0) { continue; } \
        vec3 code = s2d_coded(clamp(texel.rgb / texel.a, 0.0, 1.0)); \
        float alpha = soft ? s2d_page_alpha(code, texel.a) : texel.a; \
        total += vec4(code, 1.0) * (alpha * share); \
    }
#endif

#ifdef S2D_FILTERS
// The picture of a filter is the plane of the group. Beyond the stage there is nothing of it.
uniform highp sampler2D s2d_plane;
vec4 s2d_picture(vec2 uv) {
#ifdef S2D_TINTS
    vec2 edge = min(0.5 * s2d_logical / s2d_physical / s2d_bounds.zw, vec2(0.5));
    uv = clamp(uv, edge, 1.0 - edge);
#else
    if (s2d_outside(uv)) { return vec4(0.0); }
#endif
    vec2 p = (s2d_bounds.xy + uv * s2d_bounds.zw) * s2d_physical / s2d_logical - 0.5;
    S2D_PLANE_READ(s2d_plane, p, false, (s2d_flags & S2D_SOFT_PICTURE) != 0)
    return s2d_mixed(total, true);
}
#else
vec4 s2d_picture(vec2 uv) {
#ifndef S2D_TINTS
    if (s2d_outside(uv)) { return vec4(0.0); }
#endif
    vec2 size = vec2(textureSize(s2d_page, 0));
    ivec2 lo = ivec2(floor(s2d_region.xy * size + 0.5)), end = ivec2(floor(s2d_region.zw * size + 0.5));
    bool codes = (s2d_flags & S2D_CODES) != 0, soft = (s2d_flags & S2D_SOFT_PICTURE) != 0, smoothly = (s2d_flags & S2D_LINEAR) != 0;
    vec2 q = clamp(uv, 0.0, 1.0) * s2d_draw_size() - (smoothly ? 0.5 : 0.0);
    ivec2 first = ivec2(floor(q));
    vec2 weight = fract(q);
    int turn = s2d_place.y;
    vec4 total = vec4(0.0);
    for (int i = 0; i < 4; ++i) {
        if (i > 0 && !smoothly) { break; }
        ivec2 offset = ivec2(i & 1, i >> 1), at = first + offset;
        vec2 part = smoothly ? mix(1.0 - weight, weight, vec2(offset)) : vec2(1.0);
        // A texel by its place in the logical picture: see `readTap` in project_draw.frag.
        if (turn >= 0) {
            ivec2 local = clamp(at, ivec2(0), s2d_trim.xy - 1) - s2d_trim.zw;
            ivec2 extent = (turn & 1) == 0 ? end - lo : (end - lo).yx;
            if (any(lessThan(local, ivec2(0))) || any(greaterThanEqual(local, extent))) { continue; }
            ivec2 back = extent - 1 - local;
            at = lo + (turn == 0 ? local : turn == 1 ? ivec2(back.y, local.x) : turn == 2 ? back : ivec2(local.y, back.x));
        } else {
            at = clamp(at + lo, lo, end - 1);
        }
        vec4 texel = S2D_TEXEL(s2d_page, at, size);
        if (texel.a <= 0.0) { continue; }
        vec3 code = texel.rgb;
        if (texel.a < 1.0) { code = s2d_coded(clamp(s2d_lit(code) / texel.a, 0.0, 1.0)); }
        float alpha = soft ? s2d_page_alpha(code, texel.a) : texel.a;
        total += vec4(codes ? code : s2d_lit(code), 1.0) * (alpha * part.x * part.y);
    }
    vec4 color = s2d_mixed(total, codes);
#ifndef S2D_TINTS
    if (s2d_light.rgb != vec3(1.0) || s2d_dark != vec3(0.0)) {
        vec3 p = s2d_lit(color.rgb);
        color.rgb = s2d_coded(clamp(p * s2d_light.rgb + (1.0 - p) * s2d_dark, 0.0, 1.0));
    }
#endif
    return color;
}
#endif
#ifdef S2D_USES_SOURCE
vec4 s2d_source(vec2 uv) { return s2d_given(s2d_picture(uv)); }
#endif
#ifdef S2D_USES_TINT
// For a source of an Egret 5 filter: the codes of the tint and the opacity of the object, multiplied.
vec4 s2d_tint() {
#ifdef S2D_FILTERS
    return vec4(1.0);
#else
    return vec4(clamp(s2d_coded(s2d_light.rgb), 0.0, 1.0) * s2d_light.a, s2d_light.a);
#endif
}
#endif
#ifdef S2D_USES_SCREEN
// What is drawn already, 0 to 1 over the canvas.
uniform highp sampler2D s2d_canvas;
vec4 s2d_screen(vec2 uv) {
    vec2 p = uv * s2d_physical - 0.5;
    S2D_PLANE_READ(s2d_canvas, p, true, false)
    return s2d_given(s2d_mixed(total, true));
}
#endif

// The result of a function as light that is multiplied by its alpha. `opacity` is that of the object.
vec4 s2d_shown(vec4 result, float opacity) {
    float alpha = clamp(result.a, 0.0, 1.0);
    vec3 code = clamp(result.rgb, 0.0, 1.0);
    vec3 more = vec3(0.0);
#ifdef S2D_PREMULTIPLIED
    // What such a source has beyond its alpha is light that is added.
    more = s2d_lit(clamp(max(result.rgb, 0.0) - alpha, 0.0, 1.0)) * opacity;
    code = alpha > 0.0 ? clamp(result.rgb / max(alpha, 1.0 / 1048576.0), 0.0, 1.0) : vec3(0.0);
#endif
    float cover = alpha * opacity;
    // What is opaque or not there at all is so in both.
    if ((s2d_flags & S2D_SOFT_RESULT) != 0 && cover > 0.0 && cover < 1.0) { cover = s2d_light_alpha((code.r + code.g + code.b) / 3.0, cover); }
    return vec4(s2d_lit(code) * cover + more, cover);
}
void main() {
#ifdef S2D_FILTERS
    s2d_pixel = s2d_shown(s2d_fragment(s2d_given(s2d_picture(s2d_uv)), s2d_uv), 1.0);
#else
    if (affineClipCount > 0 && !affineVisible()) { discard; }
#ifdef S2D_TINTS
    float opacity = 1.0;
#else
    float opacity = s2d_light.a;
#endif
    s2d_pixel = s2d_shown(s2d_fragment(s2d_given(s2d_picture(s2d_uv)), s2d_uv), opacity);
#endif
}
#endif
