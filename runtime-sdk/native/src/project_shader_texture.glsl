// SPDX-License-Identifier: Apache-2.0
// An extra picture, whose number the host puts for each @. One of data gives its bytes as they are.
uniform highp sampler2D s2d_extra@;
#if S2D_DATA@ == 1
// The bytes of a page without transparency are read as they are, by the sampler that the host binds.
uniform bool s2d_veiled@;
#endif
vec4 s2d_texture@(vec2 uv) {
#if S2D_DATA@ == 1
    if (!s2d_veiled@) { return texture(s2d_extra@, uv); }
#elif defined(S2D_LIGHT_PAGES)
    // The page gives light, and the sampler mixes four texels of it and repeats it.
    return s2d_given(s2d_mixed(texture(s2d_extra@, uv), false));
#endif
#if S2D_DATA@ == 1 || !defined(S2D_LIGHT_PAGES)
    ivec2 size = textureSize(s2d_extra@, 0);
#if S2D_SMOOTH@ == 1
    vec2 p = uv * vec2(size) - 0.5, weight = fract(p);
    const int taps = 4;
#else
    vec2 p = uv * vec2(size), weight = vec2(0.0);
    const int taps = 1;
#endif
    ivec2 first = ivec2(floor(p));
    vec4 total = vec4(0.0);
    for (int i = 0; i < taps; ++i) {
        ivec2 offset = ivec2(i & 1, i >> 1), at = first + offset;
#if S2D_REPEAT@ == 1
        at -= size * ivec2(floor(vec2(at) / vec2(size)));
#else
        at = clamp(at, ivec2(0), size - 1);
#endif
        vec2 part = mix(1.0 - weight, weight, vec2(offset));
        vec4 texel = S2D_TEXEL(s2d_extra@, at, size);
#if S2D_DATA@ == 1
        if (texel.a > 0.0 && texel.a < 1.0) { texel.rgb = floor(clamp(s2d_coded(s2d_lit(texel.rgb) / texel.a), 0.0, 1.0) * 255.0 + 0.5) / 255.0; }
#else
        texel.rgb = s2d_lit(texel.rgb);
#endif
        total += texel * (part.x * part.y);
    }
#if S2D_DATA@ == 1
    return total;
#else
    return s2d_given(s2d_mixed(total, false));
#endif
#endif
}
