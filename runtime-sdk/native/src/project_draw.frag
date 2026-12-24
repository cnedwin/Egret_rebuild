// SPDX-License-Identifier: Apache-2.0
precision highp float;
precision highp int;

uniform highp sampler2D page;
uniform float opacity;
uniform bool linearFilter;
uniform vec4 region;
in vec2 uv;
in vec4 color;
in vec4 linearLight;
#ifdef EGRET_SPINE_TINT
in vec3 vertexDark;
uniform vec4 materialLight;
uniform vec3 materialDark;
#endif
out vec4 pixel;

#ifdef EGRET_MAPPED_ATLAS
uniform ivec4 logicalTrim;
uniform int quarterTurn;
#endif

vec3 linearRGB(vec3 c) {
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), greaterThan(c, vec3(0.04045)));
}

#ifdef EGRET_LIGHT_PAGES
// What the picture has at `uv`. The texture unit turns the codes of a page into light and mixes four texels of it.
vec4 readPicture(vec2 size, vec2 lo, vec2 end) {
    vec2 at;
    float cover = 1.0;
#ifdef EGRET_MAPPED_ATLAS
    if (quarterTurn >= 0) {
        vec2 logical = vec2(logicalTrim.xy), local = uv * logical, extent = end - lo;
        if ((quarterTurn & 1) != 0) extent = extent.yx;
        if (linearFilter) {
            // Beyond an edge of the whole picture lies what is on it. In the margin that was cut away there is nothing.
            local = clamp(local, vec2(0.5), logical - 0.5) - vec2(logicalTrim.zw);
            vec2 covered = clamp(min(local, extent - local) + 0.5, 0.0, 1.0);
            cover = covered.x * covered.y;
            local = clamp(local, vec2(0.5), extent - 0.5);
        } else {
            local = clamp(floor(local), vec2(0.0), logical - 1.0) - vec2(logicalTrim.zw) + 0.5;
            if (any(lessThan(local, vec2(0.0))) || any(greaterThan(local, extent))) return vec4(0.0);
        }
        switch (quarterTurn) {
            case 1: at = vec2(extent.y - local.y, local.x); break;
            case 2: at = extent - local; break;
            case 3: at = vec2(local.y, extent.x - local.x); break;
            default: at = local; break;
        }
        at += lo;
    } else
#endif
    {
        at = uv * size;
        at = clamp(linearFilter ? at : floor(at) + 0.5, lo + 0.5, end - 0.5);
    }
    return textureLod(page, at / size, 0.0) * cover;
}
#else
vec4 readTap(ivec2 texel, ivec2 lo, ivec2 end) {
    ivec2 tap;
#ifdef EGRET_MAPPED_ATLAS
    if (quarterTurn >= 0) {
        ivec2 local = clamp(texel, ivec2(0), logicalTrim.xy - 1) - logicalTrim.zw;
        ivec2 packedSize = end - lo;
        ivec2 content = (quarterTurn & 1) == 0 ? packedSize : packedSize.yx;
        if (any(lessThan(local, ivec2(0))) || any(greaterThanEqual(local, content))) return vec4(0.0);
        switch (quarterTurn) {
            case 1: tap = ivec2(content.y - 1 - local.y, local.x); break;
            case 2: tap = content - 1 - local; break;
            case 3: tap = ivec2(local.y, content.x - 1 - local.x); break;
            default: tap = local; break;
        }
        tap += lo;
    } else
#endif
    {
        tap = clamp(texel, lo, end - 1);
    }
    vec4 sampleColor = texelFetch(page, tap, 0);
    return vec4(linearRGB(sampleColor.rgb), sampleColor.a);
}
#endif

void main() {
#ifdef EGRET_AFFINE_CLIP
    if (!affineVisible()) discard;
#endif
    ivec2 size = textureSize(page, 0);
    ivec2 lo = ivec2(round(region.xy * vec2(size)));
    ivec2 end = ivec2(round(region.zw * vec2(size)));
#ifdef EGRET_LIGHT_PAGES
    vec4 value = readPicture(vec2(size), vec2(lo), vec2(end));
#else
    vec2 q = uv * vec2(size);
#ifdef EGRET_MAPPED_ATLAS
    if (quarterTurn >= 0) q = uv * vec2(logicalTrim.xy);
#endif
    vec4 value;
    if (linearFilter) {
        // The source page stores encoded linear-PMA. Decode each tap before mixing.
        vec2 shifted = q - 0.5;
        ivec2 base = ivec2(floor(shifted));
        vec2 weight = fract(shifted);
        value = mix(mix(readTap(base, lo, end), readTap(base + ivec2(1,0), lo, end), weight.x),
                    mix(readTap(base + ivec2(0,1), lo, end), readTap(base + ivec2(1,1), lo, end), weight.x), weight.y);
    } else {
        value = readTap(ivec2(floor(q)), lo, end);
    }
#endif
    // Most pictures have no tint, and its light is dear.
    vec3 tint = vec3(1.0);
    if (any(lessThan(color.rgb, vec3(0.9999)))) tint = linearRGB(color.rgb);
#ifdef EGRET_SPINE_TINT
    // Shared two-color recipe: coefficients are straight linear values, not
    // sRGB codes. The sampled color is premultiplied before both tint stages.
    float a=clamp(value.a,0.0,1.0);
    vec3 p=clamp(value.rgb,vec3(0.0),vec3(a));
    vec3 v=p*(tint*linearLight.rgb)+(vec3(a)-p)*vertexDark;
    float factor=opacity*linearLight.a*materialLight.a;
    pixel=vec4(factor*(v*materialLight.rgb+(vec3(a)-v)*materialDark),factor*a);
#else
    vec4 tinted = vec4(value.rgb * tint * linearLight.rgb, value.a) * (opacity * linearLight.a);
#ifdef EGRET_CODED_COLOR
    // Encode each unassociated source once before source-over mixing in
    // the explicit display-code RGBA8 target, as the browser canvas does.
    float a = clamp(tinted.a, 0.0, 1.0);
    vec3 u = clamp(a > 0.0 ? tinted.rgb / a : tinted.rgb, vec3(0.0), vec3(1.0));
    vec3 e = mix(12.92 * u, 1.055 * pow(u, vec3(1.0 / 2.4)) - 0.055, greaterThan(u, vec3(0.0031308)));
    pixel = vec4(a > 0.0 ? a * e : e, a);
#else
    pixel = tinted;
#endif
#endif
}
