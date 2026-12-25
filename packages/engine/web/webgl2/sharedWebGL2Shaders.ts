import type { SharedMaterial2D } from '@egret/contracts';

// A framebuffer has its first row at the bottom; frame destinations start at the top.
export const sharedWebGL2LayerVertexSource = `#version 300 es
precision highp float;
uniform vec2 origin, extent, viewportSize;
out vec2 layerUV;
const vec2 corners[6] = vec2[6](vec2(0,0), vec2(0,1), vec2(1,0), vec2(1,0), vec2(0,1), vec2(1,1));
void main() {
    vec2 corner = corners[gl_VertexID];
    vec2 position = (origin + extent * corner) / viewportSize;
    gl_Position = vec4(2.0 * position.x - 1.0, 1.0 - 2.0 * position.y, 0.0, 1.0);
    layerUV = vec2(corner.x, 1.0 - corner.y);
}`;

// Sampling an sRGB attachment recovers its linear premultiplied values.
export const sharedWebGL2LayerFragmentSource = `#version 300 es
precision highp float;
uniform sampler2D layerTexture;
in vec2 layerUV;
out vec4 color;
void main() { color = texture(layerTexture, layerUV); }`;

export const sharedWebGL2LayerEffectFragmentSource = `#version 300 es
precision highp float;
uniform sampler2D layerTexture;
uniform vec2 viewportSize, effectMin, effectMax, multiplyRG, multiplyBAddR, addGB;
in vec2 layerUV;
out vec4 color;
void main() {
    color = texture(layerTexture, layerUV);
    vec2 center = vec2(gl_FragCoord.x, viewportSize.y - gl_FragCoord.y);
    if (all(greaterThanEqual(center, effectMin)) && all(lessThan(center, effectMax))) {
        vec3 scale = vec3(multiplyRG, multiplyBAddR.x);
        vec3 add = vec3(multiplyBAddR.y, addGB);
        // Add light in linear premultiplied space and preserve coverage.
        color.rgb = min(color.rgb * scale + color.a * add, vec3(color.a));
    }
}`;

// The 128-byte payload is three float vectors followed by five uint vectors, and holds what is the same
// for every draw of a batch. `pageUnits0` and `pageUnits1` name the pages of the eight texture units: the
// index of the page in the frame, or 0xffffffff for a unit without one. The last two values of `viewport`,
// the first three of `domain` and the first two of `pageExecution` are zero: the opacity is in each vertex,
// the region in the region table, and the page's size in the region's row.
// Keep this identical in both stages; the Host verifies active offsets and block size.
const DRAW_UNIFORM = `layout(std140) uniform DrawUniform {
    vec4 viewport;
    vec4 materialLight;
    vec4 materialDark;
    uvec4 pageUnits0;
    uvec4 pageUnits1;
    uvec4 domain;
    uvec4 samplerPolicy;
    uvec4 pageExecution;
};
`;
// One window of the region table: three uvec4 for each of 341 regions.
const REGION_WINDOW = `layout(std140) uniform RegionWindow {
    uvec4 regions[1023];
};
`;
const POSITION = `    // Prepared positions use top-left backing pixels; the GL viewport starts at (0, 0).
    gl_Position = vec4(2.0 * position.x / viewport.x - 1.0,
        1.0 - 2.0 * position.y / viewport.y, 0.0, 1.0);
    vertexUV = uv;
    vertexLight = light;
    vertexDark = dark;
    drawOpacity = slotOpacity.y;
`;
// Policy 2 uses the same nearest tap as policy 0. This keeps trim, atlas rotation and addressing
// identical on exact and hardware pages. Interpolate codes only here, before ordinary light-space tint.
//
// Both programs read the texel itself. Through `sampled` or `hardwareSampled`, each of the four taps also held that
// function's linear paths, which this policy never takes, and the GPU process of Chrome 144 in Huawei's browser on a
// Maleoon 910 died as it linked either program: the browser then gives the page no WebGL2 context. Keep the taps of
// this loop direct. A region's coordinate is clamped as a float, before any conversion to integers, on each axis that
// does not repeat.
const codeFilter = (hardware: boolean, repeat: boolean): string => `vec4 sampleCodes(vec2 texels, vec2 extent) {
    vec2 shifted = texels - vec2(0.5);
    vec2 first = floor(shifted);
    vec2 weight = fract(shifted);
    vec4 total = vec4(0.0);
    for (int i = 0; i < 4; ++i) {
        vec2 offset = vec2(i & 1, i >> 1);
        vec2 at = first + offset;
        vec2 held = ${repeat ? 'mix(clamp(at, vec2(0.0), extent), at, notEqual(samplerPolicy.xy, uvec2(0u)))' : 'clamp(at, vec2(0.0), extent)'};
        vec4 tap = domain.w == 1u ? ${hardware ? 'hardwareTap((at + vec2(0.5)) / extent, 0.0)' : 'pageTap(ivec2(at), samplerPolicy.xy)'}
            : ${!hardware ? 'regionTap(ivec2(held))' : repeat ? 'hardwareRegionTexel(ivec2(held), 0)' : 'hardwareNearestRegion(held, extent)'};
        if (tap.a > 0.0) {
            vec3 light = clamp(tap.rgb / tap.a, vec3(0.0), vec3(1.0));
            vec3 code = mix(12.92 * light, 1.055 * pow(light, vec3(1.0 / 2.4)) - vec3(0.055),
                greaterThan(light, vec3(0.0031308)));
            vec2 w = mix(vec2(1.0) - weight, weight, offset);
            total += vec4(code, 1.0) * (tap.a * w.x * w.y);
        }
    }
    if (total.a == 0.0) { return vec4(0.0); }
    vec3 code = total.rgb / total.a;
    vec3 light = mix(code / 12.92, pow((code + vec3(0.055)) / 1.055, vec3(2.4)),
        greaterThan(code, vec3(0.04045)));
    return vec4(light * total.a, total.a);
}
`;
const TINTED = `vec4 tinted(vec4 value) {
    float a = clamp(value.a, 0.0, 1.0);
    // A numerical guard after sampling, never a per-tap recipe change.
    vec3 p = clamp(value.rgb, vec3(0.0), vec3(a));
    vec3 v = p * vertexLight.rgb + (vec3(a) - p) * vertexDark;
    float factor = drawOpacity * vertexLight.a * materialLight.a;
    return vec4(factor * (v * materialLight.rgb + (vec3(a) - v) * materialDark.rgb), factor * a);
}
`;
/**
 * What a draw writes to its target. A target that mixes light takes the linear premultiplied colour as it is; one
 * that mixes the stored codes, as a 2D canvas does, takes the colour encoded and then multiplied by its alpha.
 * Light added with no alpha, as an additive draw may give, is encoded as it is.
 */
// In [0,1] the sRGB curve is never below its input. Preserve exact white before premultiplication.
const finished = (srgb: boolean): string =>
  srgb
    ? `vec4 finished(vec4 c) {
    float a = clamp(c.a, 0.0, 1.0);
    vec3 u = clamp(a > 0.0 ? c.rgb / a : c.rgb, vec3(0.0), vec3(1.0));
    vec3 e = mix(12.92 * u, 1.055 * pow(u, vec3(1.0 / 2.4)) - vec3(0.055), greaterThan(u, vec3(0.0031308)));
    e = max(e, u);
    return vec4(a > 0.0 ? a * e : e, a);
}
`
    : `vec4 finished(vec4 c) { return c; }
`;

/**
 * Native objects, compilation, linking and all state remain owned by the Host.
 * The vertex stage of a sampled draw reads its region from the bound window of the region table and
 * hands it to every fragment of the triangle unchanged.
 */
export const sharedWebGL2VertexSource = `#version 300 es
precision highp float;
precision highp int;
${DRAW_UNIFORM}
${REGION_WINDOW}
layout(location = 0) in vec2 position;
layout(location = 1) in vec2 uv;
layout(location = 2) in vec4 light;
layout(location = 3) in vec3 dark;
layout(location = 4) in vec2 slotOpacity;
out vec2 vertexUV;
out vec4 vertexLight;
out vec3 vertexDark;
flat out float drawOpacity;
flat out uvec4 logicalTrim;
flat out uvec4 contentOrigin;
flat out uint quarterTurn;
// The texture unit that holds the page of the region, and the page's width and height.
flat out uvec3 pageOfRegion;
void main() {
${POSITION}
    int row = 3 * int(slotOpacity.x);
    logicalTrim = regions[row];
    contentOrigin = regions[row + 1];
    uvec4 last = regions[row + 2];
    quarterTurn = last.x;
    uint unit = 0u;
    for (int i = 1; i < 4; i++) { if (pageUnits0[i] == last.y) { unit = uint(i); } }
    for (int i = 0; i < 4; i++) { if (pageUnits1[i] == last.y) { unit = uint(i + 4); } }
    pageOfRegion = uvec3(unit, last.zw);
}
`;

/** A draw without a region has no region table to read. */
export const sharedWebGL2SolidVertexSource = `#version 300 es
precision highp float;
precision highp int;
${DRAW_UNIFORM}
layout(location = 0) in vec2 position;
layout(location = 1) in vec2 uv;
layout(location = 2) in vec4 light;
layout(location = 3) in vec3 dark;
layout(location = 4) in vec2 slotOpacity;
out vec2 vertexUV;
out vec4 vertexLight;
out vec3 vertexDark;
flat out float drawOpacity;
void main() {
${POSITION}
}
`;

/** The fragment stage of a draw without a region, for a target that mixes light or one that mixes codes. */
export const sharedWebGL2SolidFragment = (srgb: boolean): string => `#version 300 es
precision highp float;
precision highp int;
${DRAW_UNIFORM}
in vec2 vertexUV;
in vec4 vertexLight;
in vec3 vertexDark;
flat in float drawOpacity;
layout(location = 0) out vec4 fragmentColor;

${TINTED}
${finished(srgb)}
void main() { fragmentColor = finished(tinted(vec4(1.0))); }
`;
export const sharedWebGL2SolidFragmentSource = sharedWebGL2SolidFragment(false);

/**
 * A logical texel of a region of this extent: wrapped on an axis that repeats, held at the edge on one that does not.
 * The period is the region's untrimmed size, so its trimmed margins are transparent in every tile. The coordinate of a
 * region in its logical texels is clamped to its extent only on an axis that does not repeat. Both need `addressed`.
 *
 * Only the programs that repeat a region hold these. ANGLE's Direct3D translation inlines every call, so wrapping each
 * place that reads a region makes the program much slower to build; a Host builds the programs that hold a region at
 * its edge when it starts, as it did before regions could repeat, and the program that repeats one the first time a
 * batch does.
 */
const REGION_ADDRESS = `ivec2 regionIndex(ivec2 logical, ivec2 extent) {
    return ivec2(addressed(logical.x, extent.x, samplerPolicy.x), addressed(logical.y, extent.y, samplerPolicy.y));
}

vec2 regionCoordinate(vec2 coordinate, vec2 extent) {
    vec2 q = coordinate * extent;
    return mix(clamp(q, vec2(0.0), extent), q, notEqual(samplerPolicy.xy, uvec2(0u)));
}
`;

/**
 * A draw whose material asks for smaller copies reads them when it is drawn smaller than its texels: `rho` is
 * how many texels one pixel spans. Level 0 is the sample as it is without them; a deeper level is read with the
 * same bilinear rule on that level's texels, and two levels next to each other are blended. Word 9 of the
 * block is the deepest level the draw may read and word 10 how it finds its texels there: by the size of the
 * level (1), or, for a region on a page shared with others, by halving every edge of the region (0).
 *
 * The four taps of a deeper level are read in one loop through one tap: a compiler that inlines every call, as
 * ANGLE's Direct3D translation does, then holds a single fetch for every deeper read, or a single choice among the
 * eight units in the program of several pages.
 *
 * A program that repeats a region wraps its texel on each level and reads a region on a page by itself with the
 * region's address modes; any other program holds a region at its edge.
 */
const mipmapped = (
  repeat: boolean
): string => `// One texel at (at, level): of the page, addressed by modes on a level of size texels; or, of a region, its logical
${
  repeat
    ? '// texel on that level, wrapped or clamped to its logical extent, turned as it is packed and transparent outside its\n// content.'
    : '// texel on that level, clamped to its logical extent, turned as it is packed and transparent outside its content.'
}
vec4 levelTap(ivec2 at, int level, bool region, ivec2 size, uvec2 modes) {
    ivec2 index;
    if (region) {
        ivec2 clamped = ${repeat ? 'regionIndex(at, ivec2(logicalTrim.xy) >> level)' : 'clamp(at, ivec2(0), (ivec2(logicalTrim.xy) >> level) - ivec2(1))'};
        ivec2 local = clamped - (ivec2(logicalTrim.zw) >> level);
        ivec2 content = ivec2(contentOrigin.xy) >> level;
        if (any(lessThan(local, ivec2(0))) || any(greaterThanEqual(local, content))) { return vec4(0.0); }
        ivec2 packedCoordinate = local;
        switch (quarterTurn) {
            case 1u: packedCoordinate = ivec2(content.y - 1 - local.y, local.x); break;
            case 2u: packedCoordinate = content - ivec2(1) - local; break;
            case 3u: packedCoordinate = ivec2(local.y, content.x - 1 - local.x); break;
            default: break;
        }
        index = (ivec2(contentOrigin.zw) >> level) + packedCoordinate;
    } else {
        index = ivec2(addressed(at.x, size.x, modes.x), addressed(at.y, size.y, modes.y));
    }
    return decodedLevelTap(index, level);
}

vec4 atLevel(vec2 coordinate, int level) {
    ivec2 size = max(ivec2(1), ivec2(pageOfRegion.yz) >> level);
    vec2 extent = vec2(logicalTrim.xy);
    vec2 q = ${repeat ? 'regionCoordinate(coordinate, extent)' : 'clamp(coordinate * extent, vec2(0.0), extent)'};
    vec2 shifted;
    bool region = false;
${
  repeat
    ? "    // A region's address modes are clamp, or repeat on an axis that repeats.\n    uvec2 modes = samplerPolicy.xy;"
    : '    uvec2 modes = uvec2(0u);'
}
    if (domain.w == 1u) {
        vec2 position = coordinate * vec2(pageOfRegion.yz);
        shifted = position * vec2(size) / vec2(pageOfRegion.yz) - vec2(0.5);${repeat ? '' : '\n        modes = samplerPolicy.xy;'}
    } else if (domain.z == 1u) {
        shifted = q * vec2(size) / vec2(pageOfRegion.yz) - vec2(0.5);
    } else {
        shifted = q / float(1 << level) - vec2(0.5);
        region = true;
    }
    ivec2 base = ivec2(floor(shifted));
    vec2 weight = fract(shifted);
    // The two taps of each row are mixed first, then the rows, in the order the separate taps were mixed.
    vec4 top = vec4(0.0), bottom = vec4(0.0);
    for (int i = 0; i < 4; i++) {
        vec4 value = levelTap(base + ivec2(i & 1, i >> 1), level, region, size, modes);
        if (i == 0) { top = value; }
        else if (i == 1) { top = mix(top, value, weight.x); }
        else if (i == 2) { bottom = value; }
        else { bottom = mix(bottom, value, weight.x); }
    }
    return mix(top, bottom, weight.y);
}

vec4 mipmapped(vec4 top, vec2 coordinate, float rho) {
    int deepest = int(domain.y);
    float lod = clamp(log2(max(rho, 1e-6)), 0.0, float(deepest));
    if (lod <= 0.0) { return top; }
    int level = int(floor(lod));
    float blend = lod - float(level);
    vec4 near = level == 0 ? top : atLevel(coordinate, level);
    if (level >= deepest || blend == 0.0) { return near; }
    return mix(near, atLevel(coordinate, level + 1), blend);
}`;

/**
 * The fragment stage of a sampled draw, of one page or several, for a target that mixes light or codes. The program
 * of a batch of one page has one page sampler and reads it directly; the program of a batch of several pages has
 * eight and selects by the unit of the region's page.
 *
 * ANGLE's Direct3D translation inlines every call, so each place that reads a page becomes its own fetch, and in the
 * program of several pages its own choice among eight units; the time to build the program grows faster than the
 * number of those places. A nearest and a linear read of the same texels therefore share their taps, and every
 * deeper level is read through one tap in a loop: 14 reads instead of 26, a loop body counted once. Each read keeps
 * the expressions and the order of operations it had, so the values drawn are the same; on a cold browser cache the
 * program of several pages builds in about 0.4 s instead of 1.8 s. Level 0 keeps its straight reads: looping over
 * them too would build in well under 0.1 s, and draw the default region reads about twice as slowly on the same GPU.
 *
 * With `repeat`, the program also repeats a region on an axis whose address mode is repeat, by four wrapped taps when
 * linear; it draws every other batch as the program without it does. Without `repeat`, a region is held at its edge.
 */
export const sampledFragmentSource = (paged: boolean, srgb: boolean, repeat = false): string => `#version 300 es
precision highp float;
precision highp int;
${DRAW_UNIFORM}
${paged ? [0, 1, 2, 3, 4, 5, 6, 7].map(unit => `uniform highp sampler2D page${unit};`).join('\n') : 'uniform highp sampler2D page;'}
in vec2 vertexUV;
in vec4 vertexLight;
in vec3 vertexDark;
flat in float drawOpacity;
flat in uvec4 logicalTrim;
flat in uvec4 contentOrigin;
flat in uint quarterTurn;
flat in uvec3 pageOfRegion;
layout(location = 0) out vec4 fragmentColor;

vec3 decoded(vec3 value) {
    return mix(value / 12.92, pow((value + vec3(0.055)) / 1.055, vec3(2.4)),
        greaterThan(value, vec3(0.04045)));
}

vec4 decodedLevelTap(ivec2 index, int level) {
    // Canonical rows retain their CPU order on upload. RGBA8 performs no sRGB decode.
    // Every read of a page is this one fetch${paged ? " from the unit that holds the region's page" : ''}.
${
  paged
    ? `    vec4 value;
    switch (pageOfRegion.x) {
${[1, 2, 3, 4, 5, 6, 7].map(unit => `        case ${unit}u: value = texelFetch(page${unit}, index, level); break;`).join('\n')}
        default: value = texelFetch(page0, index, level); break;
    }`
    : '    vec4 value = texelFetch(page, index, level);'
}
    return vec4(decoded(value.rgb), value.a);
}

vec4 decodedPageTap(ivec2 index) { return decodedLevelTap(index, 0); }

int wrapped(int value, int period) {
    // GLSL ES leaves negative integer remainder undefined. Both % operands stay non-negative.
    return value < 0 ? period - 1 - ((-1 - value) % period) : value % period;
}

int addressed(int value, int extent, uint mode) {
    if (mode == 0u) { return clamp(value, 0, extent - 1); }
    if (mode == 1u) { return wrapped(value, extent); }
    int period = 2 * extent;
    int index = wrapped(value, period);
    return index >= extent ? period - 1 - index : index;
}
${repeat ? REGION_ADDRESS : ''}
vec4 pageTap(ivec2 index, uvec2 modes) {
    return decodedPageTap(ivec2(addressed(index.x, int(pageOfRegion.y), modes.x),
        addressed(index.y, int(pageOfRegion.z), modes.y)));
}

// The texel of the page at shifted, or, when linear, the four from shifted on, mixed by its fraction: a linear read
// has shifted its position by half a texel. Decode each integer tap before interpolation, including at repeat/mirror
// seams.
vec4 pageTaps(vec2 shifted, bool linear, uvec2 modes) {
    ivec2 base = ivec2(floor(shifted));
    vec4 top = pageTap(base, modes);
    if (!linear) { return top; }
    vec2 weight = fract(shifted);
    return mix(mix(top, pageTap(base + ivec2(1, 0), modes), weight.x),
        mix(pageTap(base + ivec2(0, 1), modes), pageTap(base + ivec2(1, 1), modes), weight.x), weight.y);
}

vec4 regionTap(ivec2 logical) {
    ivec2 index = ${repeat ? 'regionIndex(logical, ivec2(logicalTrim.xy))' : 'clamp(logical, ivec2(0), ivec2(logicalTrim.xy) - ivec2(1))'};
    ivec2 local = index - ivec2(logicalTrim.zw);
    ivec2 size = ivec2(contentOrigin.xy);
    if (any(lessThan(local, ivec2(0))) || any(greaterThanEqual(local, size))) { return vec4(0.0); }
    ivec2 packedCoordinate = local;
    switch (quarterTurn) {
        case 1u: packedCoordinate = ivec2(size.y - 1 - local.y, local.x); break;
        case 2u: packedCoordinate = size - ivec2(1) - local; break;
        case 3u: packedCoordinate = ivec2(local.y, size.x - 1 - local.x); break;
        default: break;
    }
    return decodedPageTap(ivec2(contentOrigin.zw) + packedCoordinate);
}

// The same for the logical texels of the region.
vec4 regionTaps(vec2 shifted, bool linear) {
    ivec2 base = ivec2(floor(shifted));
    vec4 top = regionTap(base);
    if (!linear) { return top; }
    vec2 weight = fract(shifted);
    return mix(mix(top, regionTap(base + ivec2(1, 0)), weight.x),
        mix(regionTap(base + ivec2(0, 1)), regionTap(base + ivec2(1, 1)), weight.x), weight.y);
}

vec4 sampled(vec2 coordinate) {
    // A nearest read and a linear read of the same texels share their taps, and each shifts its position in the
    // expression that computes it.
    if (domain.w == 1u) {
        // Existing preparation bounds these interpolated texel coordinates to 8192 or 2^20.
        vec2 q = coordinate * vec2(pageOfRegion.yz);
        bool linear = samplerPolicy.z == 1u;
        return pageTaps(linear ? q - vec2(0.5) : q, linear, samplerPolicy.xy);
    }
    vec2 extent = vec2(logicalTrim.xy);
    // Clamp after fragment interpolation, before integer conversion.
${
  repeat
    ? [
        '    vec2 q = regionCoordinate(coordinate, extent);',
        '    // A region that repeats mixes its four wrapped taps, so that tiles meet as the texels of one image do.',
        '    if (samplerPolicy.z != 1u || samplerPolicy.w == 1u || any(notEqual(samplerPolicy.xy, uvec2(0u)))) {'
      ].join('\n')
    : [
        '    vec2 q = clamp(coordinate * extent, vec2(0.0), extent);',
        '    if (samplerPolicy.z != 1u || samplerPolicy.w == 1u) {'
      ].join('\n')
}
        bool linear = samplerPolicy.z == 1u;
        return regionTaps(linear ? q - vec2(0.5) : q, linear);
    }
    vec2 r = clamp(q, vec2(0.5), extent - vec2(0.5));
    vec2 trim = vec2(logicalTrim.zw);
    vec2 size = vec2(contentOrigin.xy);
    vec2 c = clamp(r, trim + vec2(0.5), trim + size - vec2(0.5));
    vec2 coverage = min(vec2(1.0), min(max(vec2(0.0), r - trim + vec2(0.5)),
        max(vec2(0.0), trim + size + vec2(0.5) - r)));
    vec2 local = c - trim;
    vec2 packedCoordinate = local;
    switch (quarterTurn) {
        case 1u: packedCoordinate = vec2(size.y - local.y, local.x); break;
        case 2u: packedCoordinate = size - local; break;
        case 3u: packedCoordinate = vec2(local.y, size.x - local.x); break;
        default: break;
    }
    return pageTaps(vec2(contentOrigin.zw) + packedCoordinate - vec2(0.5), true, uvec2(0u)) * (coverage.x * coverage.y);
}

${mipmapped(repeat)}
${codeFilter(false, repeat)}
${TINTED}
${finished(srgb)}
void main() {
    // Derivatives are taken here, where every fragment of the draw runs: the block is the same for all of them.
    vec2 extent = domain.w == 1u ? vec2(pageOfRegion.yz) : vec2(logicalTrim.xy);
    vec2 texels = vertexUV * extent;
    float rho = max(length(dFdx(texels)), length(dFdy(texels)));
    vec4 value = samplerPolicy.z == 2u ? sampleCodes(texels, extent) : sampled(vertexUV);
    if (domain.x == 1u) { value = mipmapped(value, vertexUV, rho); }
    fragmentColor = finished(tinted(value));
}
`;
export const sharedWebGL2FragmentSource = sampledFragmentSource(false, false);
export const sharedWebGL2PagedFragmentSource = sampledFragmentSource(true, false);

/**
 * A region that repeats, read through the hardware sampler: each logical texel wrapped into the region and read at its
 * centre. Only a hardware-sampled program that repeats a region holds this.
 */
const HARDWARE_REPEAT = `int wrapped(int value, int period) {
    // GLSL ES leaves negative integer remainder undefined. Both % operands stay non-negative.
    return value < 0 ? period - 1 - ((-1 - value) % period) : value % period;
}

int addressed(int value, int extent, uint mode) {
    return mode == 1u ? wrapped(value, extent) : clamp(value, 0, extent - 1);
}
${REGION_ADDRESS}
// A region that repeats, on one level: the four logical texels around q, each wrapped into the region and read at its
// centre, mixed by hand so that tiles meet as the texels of one image do. A texel of a trimmed margin is transparent.
vec4 hardwareRegionTexel(ivec2 logical, int level) {
    ivec2 index = regionIndex(logical, max(ivec2(1), ivec2(logicalTrim.xy) >> level));
    ivec2 local = index - (ivec2(logicalTrim.zw) >> level);
    ivec2 content = ivec2(contentOrigin.xy) >> level;
    if (any(lessThan(local, ivec2(0))) || any(greaterThanEqual(local, content))) { return vec4(0.0); }
    ivec2 packedCoordinate = local;
    switch (quarterTurn) {
        case 1u: packedCoordinate = ivec2(content.y - 1 - local.y, local.x); break;
        case 2u: packedCoordinate = content - ivec2(1) - local; break;
        case 3u: packedCoordinate = ivec2(local.y, content.x - 1 - local.x); break;
        default: break;
    }
    vec2 size = vec2(max(ivec2(1), ivec2(pageOfRegion.yz) >> level));
    return hardwareTap((vec2((ivec2(contentOrigin.zw) >> level) + packedCoordinate) + vec2(0.5)) / size, float(level));
}

vec4 hardwareRepeatRegion(vec2 q, int level, bool linear) {
    vec2 shifted = q / float(1 << level) - (linear ? vec2(0.5) : vec2(0.0));
    ivec2 base = ivec2(floor(shifted));
    vec4 top = hardwareRegionTexel(base, level);
    if (!linear) { return top; }
    vec2 weight = fract(shifted);
    return mix(mix(top, hardwareRegionTexel(base + ivec2(1, 0), level), weight.x),
        mix(hardwareRegionTexel(base + ivec2(0, 1), level), hardwareRegionTexel(base + ivec2(1, 1), level), weight.x),
        weight.y);
}

`;

/**
 * Hardware-sampled fragment stage (`sampling: 'hardware'`). Page textures use `SRGB8_ALPHA8` so the GPU texture unit
 * decodes sRGB per texel before hardware `NEAREST` / `LINEAR` / `LINEAR_MIPMAP_LINEAR` filtering and wrapping,
 * replacing `4..8 × texelFetch` and `12..24 × pow()` per fragment with explicit-LOD hardware sampling.
 *
 * With `repeat`, the program also repeats a region, as `sampledFragmentSource` does; without it, a region is held at
 * its edge.
 */
export const hardwareSampledFragmentSource = (paged: boolean, srgb: boolean, repeat = false): string => `#version 300 es
precision highp float;
precision highp int;
${DRAW_UNIFORM}
${paged ? [0, 1, 2, 3, 4, 5, 6, 7].map(unit => `uniform highp sampler2D page${unit};`).join('\n') : 'uniform highp sampler2D page;'}
in vec2 vertexUV;
in vec4 vertexLight;
in vec3 vertexDark;
flat in float drawOpacity;
flat in uvec4 logicalTrim;
flat in uvec4 contentOrigin;
flat in uint quarterTurn;
flat in uvec3 pageOfRegion;
layout(location = 0) out vec4 fragmentColor;

vec4 hardwareTap(vec2 uv, float lod) {
${
  paged
    ? `    switch (pageOfRegion.x) {
${[1, 2, 3, 4, 5, 6, 7].map(unit => `        case ${unit}u: return textureLod(page${unit}, uv, lod);`).join('\n')}
        default: return textureLod(page0, uv, lod);
    }`
    : '    return textureLod(page, uv, lod);'
}
}

${repeat ? HARDWARE_REPEAT : ''}vec4 hardwareLinearRegion(vec2 q, vec2 extent, float scale, float lod) {
    float halfTexel = 0.5 * scale;
    vec2 r = clamp(q, vec2(halfTexel), max(vec2(halfTexel), extent - vec2(halfTexel)));
    vec2 trim = vec2(logicalTrim.zw);
    vec2 size = vec2(contentOrigin.xy);
    vec2 lo = trim + vec2(halfTexel);
    vec2 hi = max(lo, trim + size - vec2(halfTexel));
    vec2 c = clamp(r, lo, hi);
    vec2 coverage = min(vec2(1.0), min(max(vec2(0.0), (r - trim) / scale + vec2(0.5)),
        max(vec2(0.0), (trim + size - r) / scale + vec2(0.5))));
    vec2 local = c - trim;
    vec2 packedCoordinate = local;
    switch (quarterTurn) {
        case 1u: packedCoordinate = vec2(size.y - local.y, local.x); break;
        case 2u: packedCoordinate = size - local; break;
        case 3u: packedCoordinate = vec2(local.y, size.x - local.x); break;
        default: break;
    }
    return hardwareTap((vec2(contentOrigin.zw) + packedCoordinate) / vec2(pageOfRegion.yz), lod)
        * (coverage.x * coverage.y);
}

// The logical texel at q of a region that does not repeat, read at its centre. q is clamped to the extent.
vec4 hardwareNearestRegion(vec2 q, vec2 extent) {
    vec2 index = clamp(floor(q), vec2(0.0), extent - vec2(1.0));
    vec2 local = index - vec2(logicalTrim.zw);
    vec2 size = vec2(contentOrigin.xy);
    if (any(lessThan(local, vec2(0.0))) || any(greaterThanEqual(local, size))) { return vec4(0.0); }
    vec2 center = local + vec2(0.5);
    vec2 packedCoordinate = center;
    switch (quarterTurn) {
        case 1u: packedCoordinate = vec2(size.y - center.y, center.x); break;
        case 2u: packedCoordinate = size - center; break;
        case 3u: packedCoordinate = vec2(center.y, size.x - center.x); break;
        default: break;
    }
    return hardwareTap((vec2(contentOrigin.zw) + packedCoordinate) / vec2(pageOfRegion.yz), 0.0);
}

vec4 hardwareSampled(vec2 coordinate, float rho) {
    float lod = domain.x == 1u ? clamp(log2(max(rho, 1e-6)), 0.0, float(domain.y)) : 0.0;
    if (domain.w == 1u) {
        return hardwareTap(coordinate, lod);
    }
    vec2 extent = vec2(logicalTrim.xy);
${
  repeat
    ? [
        '    vec2 q = regionCoordinate(coordinate, extent);',
        '    if (any(notEqual(samplerPolicy.xy, uvec2(0u)))) {',
        '        bool linear = samplerPolicy.z == 1u;',
        '        if (!linear || lod <= 0.0) { return hardwareRepeatRegion(q, 0, linear); }',
        '        int level = int(floor(lod));',
        '        float blend = lod - float(level);',
        '        vec4 near = hardwareRepeatRegion(q, level, true);',
        '        if (level >= int(domain.y) || blend == 0.0) { return near; }',
        '        return mix(near, hardwareRepeatRegion(q, level + 1, true), blend);',
        '    }'
      ].join('\n')
    : '    vec2 q = clamp(coordinate * extent, vec2(0.0), extent);'
}
    if (samplerPolicy.z != 1u) {
        return hardwareNearestRegion(q, extent);
    }
    if (domain.x == 1u && domain.z == 1u) {
        return hardwareTap(clamp(coordinate, vec2(0.0), vec2(1.0)), lod);
    }
    if (lod <= 0.0) {
        return hardwareLinearRegion(q, extent, 1.0, 0.0);
    }
    int level = int(floor(lod));
    float blend = lod - float(level);
    vec4 near = hardwareLinearRegion(q, extent, float(1 << level), float(level));
    if (level >= int(domain.y) || blend == 0.0) { return near; }
    return mix(near, hardwareLinearRegion(q, extent, float(1 << (level + 1)), float(level + 1)), blend);
}

${codeFilter(true, repeat)}
${TINTED}
${finished(srgb)}
void main() {
    vec2 extent = domain.w == 1u ? vec2(pageOfRegion.yz) : vec2(logicalTrim.xy);
    vec2 texels = vertexUV * extent;
    float rho = max(length(dFdx(texels)), length(dFdy(texels)));
    vec4 value = samplerPolicy.z == 2u ? sampleCodes(texels, extent) : hardwareSampled(vertexUV, rho);
    fragmentColor = finished(tinted(value));
}
`;

export const sharedWebGL2ResolveVertexSource = `#version 300 es
precision highp float;
precision highp int;
void main() {
    vec2 position = gl_VertexID == 0 ? vec2(-1.0, -1.0) :
        (gl_VertexID == 1 ? vec2(3.0, -1.0) : vec2(-1.0, 3.0));
    gl_Position = vec4(position, 0.0, 1.0);
}
`;

/**
 * Writes the working target to the canvas as it stores colour there: light encoded at the end, or, for a target
 * that mixes codes, the codes as they are.
 */
export const sharedWebGL2ResolveFragment = (srgb: boolean, stablePresentation = false): string => `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D workingTexture;
uniform bool opaque;${stablePresentation ? '\nuniform vec2 outputSize;' : ''}
layout(location = 0) out vec4 fragmentColor;
vec3 encoded(vec3 value) {
    return mix(12.92 * value, 1.055 * pow(value, vec3(1.0 / 2.4)) - vec3(0.055),
        greaterThan(value, vec3(0.0031308)));
}
void main() {
    // SRGB8_ALPHA8 integer fetch already decodes RGB; an RGBA8 target holds codes. Both targets use the same GL row.
    ${
      stablePresentation
        ? `
    ivec2 size = textureSize(workingTexture, 0);
    vec4 value;
    if (all(equal(size, ivec2(outputSize)))) {
        value = texelFetch(workingTexture, ivec2(gl_FragCoord.xy), 0);
    } else {
        // Resample the premultiplied working target in its blend space, with clamped edge texels.
        vec2 source = gl_FragCoord.xy * vec2(size) / outputSize - vec2(0.5);
        ivec2 base = ivec2(floor(source));
        vec2 weight = fract(source);
        ivec2 lo = ivec2(0);
        ivec2 hi = size - ivec2(1);
        vec4 a = mix(texelFetch(workingTexture, clamp(base, lo, hi), 0),
            texelFetch(workingTexture, clamp(base + ivec2(1, 0), lo, hi), 0), weight.x);
        vec4 b = mix(texelFetch(workingTexture, clamp(base + ivec2(0, 1), lo, hi), 0),
            texelFetch(workingTexture, clamp(base + ivec2(1, 1), lo, hi), 0), weight.x);
        value = mix(a, b, weight.y);
    }`
        : 'vec4 value = texelFetch(workingTexture, ivec2(gl_FragCoord.xy), 0);'
    }
    if (opaque) {
        fragmentColor = vec4(${srgb ? 'clamp(value.rgb, vec3(0.0), vec3(1.0))' : 'encoded(clamp(value.rgb, vec3(0.0), vec3(1.0)))'}, 1.0);
        return;
    }
    float a = clamp(value.a, 0.0, 1.0);
    vec3 c = clamp(value.rgb, vec3(0.0), vec3(a));
    if (a == 0.0) { fragmentColor = vec4(0.0); }
    else { fragmentColor = ${srgb ? 'vec4(c, a)' : 'vec4(a * encoded(c / a), a)'}; }
}
`;
export const sharedWebGL2ResolveFragmentSource = sharedWebGL2ResolveFragment(false);

/** FUNC_ADD for RGB and alpha; admission separately restricts add-preserve to opaque output. */
export function sharedWebGL2BlendFactors(blend: SharedMaterial2D['blend']): readonly [number, number, number, number] {
  switch (blend) {
    case 'normal':
      return [1, 771, 1, 771];
    case 'add-accumulate':
      return [1, 1, 1, 1];
    case 'add-preserve':
      return [1, 1, 0, 1];
    case 'multiply-factor':
      return [774, 771, 1, 771];
    case 'screen':
      return [1, 769, 1, 771];
    // What is drawn takes away from what is there, by its alpha, and adds nothing.
    case 'erase':
      return [0, 771, 0, 771];
    default:
      throw new TypeError('Unsupported shared blend');
  }
}
