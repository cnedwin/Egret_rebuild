// SPDX-License-Identifier: Apache-2.0
// The shader text of the character materials: skin, hair, eyes and silk, each as pieces for the slots of the standard
// WebGPU surface. Every model at stylization 0 gives back no more light than falls on it,
// to within three hundredths where the view grazes.
// Skin: the diffusion profile of Burley, "Extending the Disney BRDF to a BSDF with Integrated Subsurface Scattering"
// (2015), applied here to the light over a ball, band by band. Hair: the lobes of Marschner et al., "Light Scattering
// from Human Hair Fibers" (2003). Silk: GGX after Burley (2012) and Heitz (2014); the sheen of Estevez and Kulla (2017).

import { defineShaderExtension3D, type ShaderExtension3D } from './MaterialExtension3D.js';

/** The surfaces of a person that have a reflection model of their own. */
export type CharacterKind3D = 'skin' | 'hair' | 'eye' | 'silk';

/** Where one parameter lies in the uniform block, in floats, with its value to start with and the values it may take. */
export interface CharacterParameter3D {
  readonly at: number;
  readonly value: number | readonly [number, number, number];
  readonly min: number;
  readonly max: number;
}
/** A parameter that is one number. */
export interface CharacterNumber3D extends CharacterParameter3D {
  readonly value: number;
}
/** A parameter that is a colour, linear red, green and blue. */
export interface CharacterColor3D extends CharacterParameter3D {
  readonly value: readonly [number, number, number];
}
const scalar = (at: number, value: number, min = 0, max = 1): CharacterNumber3D => ({ at, value, min, max });
const color = (at: number, value: readonly [number, number, number]): CharacterColor3D => ({
  at,
  value,
  min: 0,
  max: 16
});

const SHARED = {
  stylization: scalar(0, 0),
  contour: scalar(1, 0.35),
  rim: scalar(2, 0.35),
  rimWidth: scalar(3, 0.3),
  shadowColor: color(4, [0.8, 0.8, 0.95]),
  shadowEdge: scalar(7, 0.42),
  contourColor: color(8, [0.12, 0.05, 0.05]),
  shadowSoftness: scalar(11, 0.06, 0.005, 0.5),
  rimColor: color(12, [1, 0.95, 0.88])
} as const;

/** Every parameter of each kind. Colours take three floats. */
export const CHARACTER_PARAMETERS_3D = {
  skin: {
    ...SHARED,
    shadowColor: color(4, [1, 0.8, 0.8]),
    scatterColor: color(16, [1, 0.37, 0.19]),
    scatterDistance: scalar(19, 0.0037, 0, 1),
    curvature: scalar(20, 35, 0, 10000),
    thickness: scalar(21, 0, 0, 10),
    faceShadow: scalar(22, 1)
  },
  hair: {
    ...SHARED,
    rim: scalar(2, 0.25),
    rimWidth: scalar(3, 0.2),
    highlightColor: color(16, [1, 1, 1]),
    highlight: scalar(19, 1),
    secondaryColor: color(20, [1, 0.82, 0.62]),
    secondary: scalar(23, 0.3),
    highlightShift: scalar(24, 0.08, -1, 1),
    secondaryShift: scalar(25, -0.12, -1, 1),
    shiftVariation: scalar(26, 0.12),
    secondaryRoughness: scalar(27, 0.55, 0.1, 1),
    flatten: scalar(28, 0.6),
    translucency: scalar(29, 0.35),
    depth: scalar(30, 0.05, 0, 10),
    dither: scalar(31, 0)
  },
  eye: {
    ...SHARED,
    contour: scalar(1, 0),
    rim: scalar(2, 0),
    irisColor: color(16, [1, 1, 1]),
    irisRadius: scalar(19, 0.25, 0.001, 1),
    irisDepth: scalar(20, 0.5),
    pupil: scalar(21, 1, 0.3, 2.5),
    corneaRoughness: scalar(22, 0.12, 0.045, 1),
    corneaBulge: scalar(23, 0.6),
    caustic: scalar(24, 0.6),
    limbus: scalar(25, 0.5),
    catchlight: scalar(26, 0.35),
    lidShadow: scalar(27, 0.45),
    irisX: scalar(28, 0.5, -16, 16),
    irisY: scalar(29, 0.5, -16, 16)
  },
  silk: {
    ...SHARED,
    sheenColor: color(16, [1, 1, 1]),
    sheen: scalar(19, 0.18),
    secondColor: color(20, [1, 1, 1]),
    changeable: scalar(23, 0),
    anisotropy: scalar(24, 0.75),
    threadAngle: scalar(25, 0, -Math.PI, Math.PI),
    translucency: scalar(26, 0),
    sheenRoughness: scalar(27, 0.35, 0.2, 1),
    luster: scalar(28, 0.45)
  }
} as const satisfies Record<CharacterKind3D, Record<string, CharacterParameter3D>>;

/** Floats of the head's place: right, up and forward as three vec4, the centre in their last components. */
export const CHARACTER_HEAD_AT_3D = 32;
/** Floats of the uniform block every kind has. */
export const CHARACTER_FLOATS_3D = 44;

/** The maps a kind may have besides those of a standard material. */
export const CHARACTER_TEXTURES_3D = {
  skin: ['thicknessMap', 'faceShadowMap'],
  hair: ['directionMap', 'strandMap'],
  eye: [],
  silk: ['threadMap']
} as const satisfies Record<CharacterKind3D, readonly string[]>;

// The names the renderer gives an extension's uniform block, an array of vec4f, and its sampler.
const BLOCK = 'extensionParams',
  SAMPLER = 'extensionSampler';

const COMMON = /* wgsl */ `
var<private> egretSmooth: vec3f = vec3f(0.0, 0.0, 1.0);   // the interpolated normal, on the side that is seen
var<private> egretMapped: vec3f = vec3f(0.0, 0.0, 1.0);   // the normal with its map
var<private> egretSunWay: vec3f = vec3f(0.0);             // toward the first light with a shadow map
var<private> egretUnder: vec3f = vec3f(1.0);              // the share of light that enters the surface
var<private> egretSunIndex: i32 = -1;
var<private> egretPlace: vec4f = vec4f(0.0);              // where the surface is, and how far toward that light to look again
fn egretGloss(facing: f32, f0: vec3f) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - clamp(facing, 0.0, 1.0), 5.0); }
// The GGX distribution times the joint masking term, times PI, in the units of the engine's lights.
fn egretGgx(nh: f32, nl: f32, nv: f32, a: f32) -> f32 {
    let a2 = a * a;
    let d = nh * nh * (a2 - 1.0) + 1.0;
    return a2 / (d * d) * 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 0.0001);
}
// What the mirror lobes leave for the light that enters, from the split-sum fit the engine lights surroundings with. It
// follows the view alone, so that with all light round it a surface never gives back more than it got.
fn egretLeft(f0: vec3f, rough: f32, nv: f32) -> vec3f {
    let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
    let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    // The fit is a little low where the view grazes.
    return clamp(1.0 - f0 * (r.z - 1.04 * a) - (r.w + 1.04 * a) - 0.085 * exp2(-14.0 * nv), vec3f(0.0), vec3f(1.0));
}
// Lambert's cosine reaching past the terminator, holding the same light in all.
fn egretWrap(cosine: f32, reach: f32) -> f32 { return max(cosine + reach, 0.0) / ((1.0 + reach) * (1.0 + reach)); }
// Draws a gradient in to two tones. At 0 it is the gradient; the border narrows as the style grows, so none jumps in.
fn egretTone(light: vec3f, edge: vec3f) -> vec3f {
    let style = $stylization;
    let half = mix(0.5, $shadowSoftness, sqrt(style));
    let middle = mix(vec3f(0.5), max(edge, vec3f(0.0)), style);
    // However low the edge, a spot without light stays in the shade.
    return mix(light, 0.8 * smoothstep(max(middle - half, vec3f(0.0)), middle + half, light), style);
}
// The painted light along an edge. It takes the place of what is there rather than adding to it.
fn egretEdge(lit: vec3f, normal: vec3f, view: vec3f, l: vec3f, visible: f32) -> vec3f {
    let turned = 1.0 - max(dot(normal, view), 0.0);
    let line = smoothstep(1.0 - $rimWidth, 1.0 - 0.6 * $rimWidth, turned);
    return mix(lit, 0.9 * $rimColor, $rim * $stylization * line * visible * smoothstep(-0.2, 0.5, dot(normal, l)));
}
// A dark line where the surface turns away.
fn egretInk(color: vec3f, normal: vec3f, view: vec3f) -> vec3f {
    let line = 1.0 - smoothstep(0.12, 0.4, abs(dot(normal, view)));
    return color * mix(vec3f(1.0), $contourColor, $contour * $stylization * line);
}
`;

/** Finds the first light with a shadow map. The shade looks at it again from `reach` metres toward it. */
const sunBeyond = (reach: string): string => /* wgsl */ `
    egretPlace = vec4f(input.worldPosition, ${reach});
    for (var i = 0; i < i32(frame.lightCounts.x); i++) {
        if (frame.directionalDirection[i].w < 0.0) { continue; }
        egretSunIndex = i;
        egretSunWay = -frame.directionalDirection[i].xyz;
        break;
    }
`;
const NORMALS = /* wgsl */ `
    egretMapped = s.normal;
    egretSmooth = normalize(input.normal);
    if (dot(egretSmooth, egretMapped) < 0.0) { egretSmooth = -egretSmooth; }
`;
// The place is off the surface, so it needs no slope bias. Its edge shows on skin and cloth, where the single tap that
// fog makes do with would draw the texels of the shadow map as steps.
const BEYOND = /* wgsl */ `
fn egretBeyond(first: i32, at: vec3f, cascaded: bool) -> f32 {
    var slot = first;
    if (cascaded) {
        let viewDepth = -(frame.view * vec4f(at, 1.0)).z;
        let count = i32(frame.cascadeInfo.y);
        var cascade = 0;
        for (var c = 0; c < 3; c++) { if (c < count - 1 && viewDepth > frame.cascadeSplits[c]) { cascade = c + 1; } }
        if (viewDepth >= frame.cascadeSplits[cascade]) { return 1.0; }
        slot += cascade;
    }
    let clip = frame.shadowMatrix[slot] * vec4f(at, 1.0);
    if (clip.w <= 0.0) { return 1.0; }
    let ndc = clip.xyz / clip.w * 0.5 + 0.5;
    if (any(ndc < vec3f(0.0)) || any(ndc > vec3f(1.0))) { return 1.0; }
    let rect = frame.shadowRect[slot];
    let corner = rect.xy + rect.zw;
    let texel = 1.0 / vec2f(textureDimensions(shadowMap));
    let lower = min(rect.xy, corner) + 0.5 * texel;
    let upper = max(rect.xy, corner) - 0.5 * texel;
    let uv = rect.xy + ndc.xy * rect.zw;
    let reach = max(vec2f(frame.shadowParams[slot].z), 0.75 * texel);
    let depth = ndc.z - frame.shadowParams[slot].x;
    var lit = 0.0;
    for (var tap = 0; tap < 4; tap++) {
        // Four corners of a square that is turned, so that no two taps share a row or a column of texels.
        let side = vec2f(f32(tap & 1), f32(tap >> 1u)) * 2.0 - 1.0;
        let off = vec2f(0.65 * side.x - 0.25 * side.y, 0.25 * side.x + 0.65 * side.y) * reach;
        lit += textureSampleCompareLevel(shadowMap, shadowSampler, clamp(uv + off, lower, upper), depth);
    }
    return 0.25 * lit;
}
`;
// Whether the light would be seen from a little way toward it, past the thin part that is lit. What is seen already is
// seen from there too, so only spots in shadow pay for the second look. Other lights are as visible from anywhere near.
const FAR = /* wgsl */ `
    var far = lightVisible;
    if (lightVisible < 0.99 && egretSunIndex >= 0 && all(l == egretSunWay)) {
        far = max(far, egretBeyond(i32(frame.directionalDirection[egretSunIndex].w), egretPlace.xyz + l * egretPlace.w,
            f32(egretSunIndex) == frame.cascadeInfo.x));
    }
`;
/** Threads and strands: `along` becomes the way they run over the surface, `way` being their share of u and of v. */
const threads = (way: string): string => /* wgsl */ `
    {
        let way = ${way};
        // A mesh without tangents of its own has the way of u from how the coordinates change over the screen.
        let turn = duvx.x * duvy.y - duvx.y * duvy.x;
        var alongU = (dpx * duvy.y - dpy * duvx.y) * sign(turn);
        var alongV = (dpy * duvx.x - dpx * duvy.x) * sign(turn);
        let given = input.tangent.xyz;
        if (geometryHasTangent && dot(given, given) > 1.0e-12) {
            let hand = select(input.tangent.w, input.tangent.w - 64.0, input.tangent.w > 32.0);
            alongU = given;
            alongV = cross(egretSmooth, given) * select(1.0, -1.0, hand < 0.0) * select(-1.0, 1.0, nearSide);
        }
        alongU /= max(length(alongU), 1.0e-20);
        alongV /= max(length(alongV), 1.0e-20);
        egretAlong = alongU * way.x + alongV * way.y;
        egretAlong -= egretMapped * dot(egretMapped, egretAlong);
        let size = dot(egretAlong, egretAlong);
        if (size > 1.0e-8) { egretAlong *= inverseSqrt(size); }
        else { egretAlong = normalize(cross(egretMapped, vec3f(0.31, 0.87, 0.38))); }
    }
`;

// ---------------------------------------------------------------------------------------------------------- Skin
// Light that enters a ball spreads over it: each band of its spherical harmonics fades by what the profile's Hankel
// transform leaves of a wave that long. The mean stays, so no light is made or lost. Bands past the sixth fade as the
// tenth does. Against direct integration over the ball the error stays below 0.01 up to a fifth of its radius.
const SCATTER = /* wgsl */ `
var<private> egretKept1: vec3f = vec3f(0.0);
var<private> egretKept2: vec3f = vec3f(0.0);
var<private> egretKept4: vec3f = vec3f(0.0);
var<private> egretKept6: vec3f = vec3f(0.0);
var<private> egretKeptRest: vec3f = vec3f(1.0);
fn egretKeep(spread: vec3f, band: f32) -> vec3f {
    let x = spread * spread * band * (band + 1.0);
    return 0.25 * inverseSqrt(1.0 + x) + 0.75 * inverseSqrt(1.0 + 9.0 * x);
}
// \`spread\` is the profile's length over the radius the surface is bent to.
fn egretScatter(spread: vec3f) {
    egretKeptRest = egretKeep(spread, 10.0);
    egretKept1 = 0.5 * (egretKeep(spread, 1.0) - egretKeptRest);
    egretKept2 = 0.3125 * (egretKeep(spread, 2.0) - egretKeptRest);
    egretKept4 = -0.09375 * (egretKeep(spread, 4.0) - egretKeptRest);
    egretKept6 = 0.05078125 * (egretKeep(spread, 6.0) - egretKeptRest);
}
// The clamped cosine with its bands faded.
fn egretSpread(c: vec3f) -> vec3f {
    let c2 = c * c;
    let p2 = 1.5 * c2 - 0.5;
    let p4 = (4.375 * c2 - 3.75) * c2 + 0.375;
    let p6 = ((14.4375 * c2 - 19.6875) * c2 + 6.5625) * c2 - 0.3125;
    return max(egretKeptRest * max(c, vec3f(0.0)) + 0.25 * (1.0 - egretKeptRest) + egretKept1 * c + egretKept2 * p2
        + egretKept4 * p4 + egretKept6 * p6, vec3f(0.0));
}
`;
const skin = (thicknessMap: boolean, faceMap: boolean): Record<string, string> => ({
  declare:
    COMMON +
    SCATTER +
    /* wgsl */ `
var<private> egretThrough: vec3f = vec3f(0.0);            // what comes out on the other side
var<private> egretCrossed: vec3f = vec3f(0.0);            // the way through, in lengths of the profile
var<private> egretRound: f32 = 0.0;                       // 1 for a finger, whose way through is short at its edges
fn egretPass(crossed: vec3f) -> vec3f { return 0.25 * exp(-crossed) + 0.75 * exp(-crossed / 3.0); }
var<private> egretFace: vec4f = vec4f(0.0);
var<private> egretThickness: vec2f = vec2f(1.0);
`,
  base:
    (thicknessMap
      ? `    egretThickness = textureSample(thicknessMap, ${SAMPLER}, input.uv).rg;\n`
      : '    egretThickness = vec2f(1.0);\n') +
    (faceMap ? `    egretFace = textureSample(faceShadowMap, ${SAMPLER}, input.uv);\n` : ''),
  surface:
    NORMALS +
    /* wgsl */ `
    let skinPath = max($scatterColor * $scatterDistance / 3.5, vec3f(1.0e-6));
    egretScatter(skinPath * $curvature * egretThickness.g);
    if ($thickness > 0.0) {
        let deep = $thickness * egretThickness.r;
        egretRound = min(0.5 * deep * $curvature * egretThickness.g, 1.0);
        egretCrossed = deep / skinPath;
        egretThrough = egretPass(egretCrossed * (1.0 - 0.5 * egretRound));
    }
    egretFace.b *= $faceShadow * $stylization * step(0.5, dot($headUp, $headUp));
    s.f0 = vec3f(0.028);
    egretUnder = egretLeft(s.f0, s.roughness, max(dot(egretMapped, s.view), 0.0));
    {
        // A thin part leaves its own shadow behind; a painted face leaves all of the head's.
        let thin = 0.004 + 2.0 * $thickness * egretThickness.r * step(0.002, egretThrough.r);
        ${sunBeyond('mix(min(thin, 0.03), 0.2, egretFace.b)')}
    }
    s.normal = normalize(mix(egretMapped, egretSmooth + 0.6 * s.view, 0.7 * $stylization));
`,
  irradiance: /* wgsl */ `
    irradiance *= mix(vec3f(1.0), $shadowColor, $stylization);
    s.normal = egretMapped;
`,
  declareColor: BEYOND,
  shade: /* wgsl */ `${FAR}
    let style = $stylization;
    let bent = dot(egretMapped, l);
    let smoothed = dot(egretSmooth, l);
    let nv = max(dot(egretMapped, s.view), 0.0001);
    let h = normalize(l + s.view);
    let gloss = egretGloss(dot(s.view, h), s.f0);
    // Red travels furthest and sees least of the small bumps.
    var light = egretSpread(mix(vec3f(bent), vec3f(smoothed), clamp($scatterColor * 0.75, vec3f(0.0), vec3f(1.0))));
    // Past the terminator the skin shades itself in the map, but the light there came in from the lit side.
    let open = mix(lightVisible, max(lightVisible, far), 1.0 - smoothstep(-0.05, 0.25, smoothed));
    light *= pow(vec3f(open), 1.0 - 0.45 * clamp($scatterColor, vec3f(0.0), vec3f(1.0)) * min($scatterDistance * 270.0, 1.0));
    light = egretTone(light, vec3f($shadowEdge) - 0.05 * $scatterColor);
    ${
      faceMap
        ? /* wgsl */ `
    if (egretFace.b > 0.0) {
        // The map says how far round the head the light may go before this spot falls into shadow.
        let level = l - $headUp * dot($headUp, l);
        let around = level / max(length(level), 0.0001);
        let last = mix(egretFace.g, egretFace.r, smoothstep(-0.06, 0.06, dot($headRight, around)));
        let turned = 0.5 - 0.5 * dot($headForward, around);
        let border = max($shadowSoftness * 0.35, 0.004);
        let painted = 0.8 * far * smoothstep(vec3f(turned - border), vec3f(turned + border), vec3f(last) + 0.012 * $scatterColor);
        // A light overhead comes from no side of the head, so the map gives way to the drawn shade.
        light = mix(light, painted, egretFace.b * smoothstep(0.1, 0.4, length(level)));
    }`
        : ''
    }
    let nl = max(bent, 0.0);
    let nh = max(dot(egretMapped, h), 0.0);
    // Oil over skin: a broad lobe and a tighter one.
    let a = s.roughness * s.roughness;
    let shine = mix(egretGgx(nh, nl, nv, min(a * 1.2, 1.0)), egretGgx(nh, nl, nv, max(a * 0.45, 0.002)), 0.3) * gloss * nl * lightVisible;
    var behind = vec3f(0.0);
    if (egretThrough.r > 0.0 && smoothed < 0.3) {
        behind = 0.5 * egretPass(egretCrossed * mix(1.0, abs(smoothed), egretRound)) * egretWrap(-smoothed, 0.3) * far;
    }
    var lit = s.albedo * egretUnder * (light * (1.0 - 0.5 * egretThrough) + behind) + shine * mix(1.0, 0.35, style);
    return egretEdge(lit, egretSmooth, s.view, l, open) * radiance;
`,
  lit: '    color = egretInk(color, egretSmooth, s.view);\n'
});

// ---------------------------------------------------------------------------------------------------------- Hair
const hair = (directionMap: boolean, strandMap: boolean): Record<string, string> => ({
  declare:
    COMMON +
    /* wgsl */ `
var<private> egretAlong: vec3f = vec3f(0.0, 1.0, 0.0);
var<private> egretBody: vec3f = vec3f(0.0, 0.0, 1.0);
var<private> egretStrand: vec2f = vec2f(0.5, 1.0);
${directionMap ? 'var<private> egretWay: vec2f = vec2f(0.0, 1.0);' : ''}
// How much light a strand sends along itself, over the sine of the angles; the same in all for every width.
fn egretCone(x: f32, width: f32) -> f32 { return exp(-0.5 * x * x / (width * width)) / (width * 2.5066283); }
fn egretRing(x: f32, width: f32, edge: f32) -> f32 {
    let cone = egretCone(x, width);
    let peak = 1.0 / (width * 2.5066283);
    // The style presses the peak into a band with a clear border.
    let half = mix(0.5, 0.12, $stylization);
    return mix(cone, 0.75 * peak * smoothstep(edge - half, edge + half, cone / peak), $stylization);
}
// Interleaved gradient noise, after Jimenez (2014).
fn egretNoise(at: vec2f) -> f32 { return fract(52.9829189 * fract(dot(at, vec2f(0.06711056, 0.00583715)))); }
`,
  base:
    (directionMap ? `    egretWay = textureSample(directionMap, ${SAMPLER}, input.uv).rg * 2.0 - 1.0;\n` : '') +
    (strandMap
      ? `    egretStrand = textureSample(strandMap, ${SAMPLER}, input.uv).rg;\n`
      : '    egretStrand = vec2f(0.5, 1.0);\n'),
  // A pass of several samples a pixel covers the share of them that the strands do. One whose image moves by a part of
  // a pixel each frame has one sample, so the grain keeps that share of the pixels, another each frame, and temporal
  // anti-aliasing adds them up. A shadow map is drawn by another matrix and keeps a clean cut: its last two rows tell,
  // which the jitter leaves alone. The last by itself is the same for a sun and a camera without perspective. The last
  // frame's jitter, in zw, does not count: the first frame after temporal anti-aliasing has several samples again.
  depth: /* wgsl */ `
    {
        let other = frame.viewProjection - frameExt.viewProjection;
        let same = all(abs(vec4f(other[0].w, other[1].w, other[2].w, other[3].w)) < vec4f(0.0001))
            && all(abs(vec4f(other[0].z, other[1].z, other[2].z, other[3].z)) < vec4f(0.0001));
        let moving = any(frameExt.jitter.xy != vec2f(0.0));
        if (same && (moving || $dither > 0.5)) {
            let turn = select(0.0, 5.588238 * (frameExt.time.z % 64.0), moving);
            if (base.a < max(egretNoise(input.clip.xy + turn), 0.004)) { discard; }
            base.a = 1.0;
        }
    }
`,
  surface:
    NORMALS +
    threads(directionMap ? 'egretWay' : 'vec2f(0.0, 1.0)') +
    /* wgsl */ `
    // Cards face every way: the ball around the head gives the whole of the hair one light and one shade.
    // Below its middle the ball goes on as a column, as long hair does.
    var ball = input.worldPosition - $headCenter;
    ball -= $headUp * min(dot(ball, $headUp), 0.0);
    egretBody = normalize(mix(egretMapped, ball / max(length(ball), 0.0001), $flatten * step(0.5, dot($headUp, $headUp)) * 0.999));
    occlusion *= egretStrand.y;
    s.f0 = vec3f(0.046);
    ${sunBeyond('$depth')}
    s.normal = normalize(mix(egretBody, egretBody + 0.6 * s.view, 0.7 * $stylization));
`,
  irradiance: /* wgsl */ `
    irradiance *= mix(vec3f(1.0), $shadowColor, $stylization);
    {
        // The mirror of a strand is a cone, so its reflection comes from the side of it that faces the eye.
        let facing = s.view - egretAlong * dot(egretAlong, s.view);
        let round = normalize(facing / max(length(facing), 0.05) - egretAlong * $highlightShift);
        s.normal = normalize(mix(egretBody, round, 0.5));
    }
`,
  prefiltered: '        s.normal = egretBody;\n',
  declareColor: BEYOND,
  shade: /* wgsl */ `${FAR}
    let style = $stylization;
    let t = egretAlong;
    let sinL = clamp(dot(t, l), -1.0, 1.0);
    let sinV = clamp(dot(t, s.view), -1.0, 1.0);
    let cosL = sqrt(1.0 - sinL * sinL);
    let cosV = sqrt(1.0 - sinV * sinV);
    let cosAround = clamp((dot(l, s.view) - sinL * sinV) / max(cosL * cosV, 0.0001), -1.0, 1.0);
    let halfAround = sqrt(max(0.5 + 0.5 * cosAround, 0.0));
    let gloss = egretGloss(sqrt(max(0.5 + 0.5 * dot(l, s.view), 0.0)), s.f0) * $highlight;
    let moved = sinL + sinV - (egretStrand.x - 0.5) * $shiftVariation * 2.0;
    let width = max(s.roughness * s.roughness, 0.02);
    let wide = max($secondaryRoughness * $secondaryRoughness, 0.03);
    let side = dot(egretBody, l);
    // Cards lie millimetres over each other, so the map alone would cut every highlight into the shapes of the cards.
    let seen = mix(lightVisible, max(lightVisible, far), 0.65);
    let front = smoothstep(-0.25, 0.4, side) * seen;
    // Light from behind passes strands at the edge of the hair and is caught where the eye looks further into it.
    let facing = clamp(dot(egretMapped, s.view), 0.0, 1.0);
    let thin = (1.0 - facing) * (1.0 - facing) * (1.0 - facing);
    // Light off the strand's skin, white, moved toward the root.
    let mirror = egretRing(moved - $highlightShift, width, 0.45) * 0.25 * mix(halfAround, 0.9, style)
        * mix(thin, 1.0, smoothstep(-0.7, 0.2, cosAround));
    // Light that has been through the strand twice: coloured, wider, moved toward the tip.
    let inner = egretRing(moved - $secondaryShift, wide, 0.55) * mix(0.8671 * exp(5.0 * (cosAround - 1.0)), 0.25, style);
    // Light straight through, from behind.
    let through = egretCone(moved, max(width, 0.12) * 1.5) * 0.655 * exp(-3.0 * (cosAround + 1.0));
    let body = egretTone(vec3f(egretWrap(side, 0.2) * mix(seen, max(lightVisible, far), 1.0 - smoothstep(-0.05, 0.25, side))), vec3f($shadowEdge));
    // What one path takes the next does not have.
    let stay = 1.0 - min(gloss, vec3f(1.0));
    // A strand sends a twentieth of its light through itself twice, a fifth of the 0.3 there is to start with. More
    // turns dark hair blond with the light behind the eye. The painted band is as strong as it says.
    let twice = $secondary * mix(0.2, 1.0, style);
    let tint = max(s.albedo, vec3f(0.0001));
    var lit = gloss * $highlightColor * mirror * PI * front
        + stay * (twice * min(sqrt(tint) * $secondaryColor, vec3f(1.0)) * inner * PI * front
        + (1.0 - twice) * ($translucency * sqrt(tint) * mix(tint, vec3f(1.0), thin) * through * PI * far + (1.0 - $translucency) * s.albedo * body));
    lit = mix(lit, lit + s.albedo * $translucency * body * (1.0 - twice), style);
    return egretEdge(lit, normalize(egretBody + egretMapped), s.view, l, front) * radiance;
`,
  // A card is no mirror, and the strands on it have shown what they reflect: past this, screen reflections and other
  // effects that ask the surface are to find nothing smooth there.
  lit: '    color = egretInk(color, normalize(egretBody + egretMapped), s.view);\n    s.roughness = 1.0;\n'
});

// ----------------------------------------------------------------------------------------------------------- Eye
const eye = (): Record<string, string> => ({
  declare:
    COMMON +
    SCATTER +
    /* wgsl */ `
var<private> egretIris: f32 = 0.0;                 // 1 on the iris, 0 on the white
var<private> egretOut: vec3f = vec3f(0.0);         // from the middle of the iris to here, 1 long at its border
var<private> egretAround: vec3f = vec3f(0.0);      // the light there is, for the painted highlight
`,
  base: /* wgsl */ `
    {
        let normal = normalize(input.normal);
        let toEye = normalize(frame.cameraPosition.xyz - input.worldPosition);
        let turn = duvx.x * duvy.y - duvx.y * duvy.x;
        let scale = $irisRadius * select(1.0 / turn, 0.0, abs(turn) < 1.0e-20);
        // How far the iris reaches along u and v in the world.
        let alongU = (dpx * duvy.y - dpy * duvx.y) * scale;
        let alongV = (dpy * duvx.x - dpx * duvy.x) * scale;
        let place = (input.uv - vec2f($irisX, $irisY)) / $irisRadius;
        let far = length(place);
        egretIris = 1.0 - smoothstep(0.93, 1.04, far);
        egretOut = (alongU * place.x + alongV * place.y) / max(length(alongU), 1.0e-12);
        // Under the cornea the iris lies deeper, most in the middle, and the view bends toward it.
        let deep = $irisDepth * length(alongU) * max(1.0 - far * far, 0.0);
        let bent = refract(-toEye, normal, 1.0 / 1.336);
        let shift = bent * (deep / max(-dot(bent, normal), 0.35)) + normal * deep;
        var seen = place + vec2f(dot(shift, alongU) / max(dot(alongU, alongU), 1.0e-20), dot(shift, alongV) / max(dot(alongV, alongV), 1.0e-20));
        let reach = length(seen);
        seen *= min(1.0, 0.995 / max(reach, 0.0001));
        // The pupil opens and closes while the border stays.
        seen *= mix(1.0 / $pupil, 1.0, smoothstep(0.0, 1.0, min(reach, 1.0)));
        let at = mix(input.uv, vec2f($irisX, $irisY) + seen * $irisRadius, step(far, 1.0));
        base = material.color * input.color * textureSampleGrad(mapTexture, mapSampler, at, duvx, duvy);
        let up = select(vec3f(0.0, 1.0, 0.0), $headUp, dot($headUp, $headUp) > 0.5);
        let height = dot(egretOut, up);
        var paint = $irisColor * (1.0 - $limbus * smoothstep(0.72, 0.98, far));
        // Painted eyes are dark under the lid and glow below.
        paint *= mix(1.0, mix(1.5, 0.45, smoothstep(-0.75, 0.6, height)), $stylization);
        base = vec4f(base.rgb * mix(vec3f(1.0), paint, egretIris), base.a);
        base = vec4f(base.rgb * (1.0 - $lidShadow * smoothstep(0.2, 1.3, height)), base.a);
    }
`,
  surface:
    NORMALS +
    /* wgsl */ `
    let outward = egretOut / max(length(egretOut), 0.0001);
    let off = min(length(egretOut), 1.0);
    // The cornea is bent more than the ball. A mesh that has it already needs none of this.
    egretMapped = normalize(egretMapped + outward * (0.27 * $corneaBulge * off * (1.0 - off * off * off * off)));
    egretScatter(vec3f(0.12, 0.05, 0.03));
    s.f0 = vec3f(0.025);
    s.roughness = mix(s.roughness, $corneaRoughness, egretIris);
    egretUnder = egretLeft(s.f0, s.roughness, max(dot(egretMapped, s.view), 0.0));
    s.normal = egretMapped;
`,
  irradiance: /* wgsl */ `
    irradiance *= mix(vec3f(1.0), $shadowColor, $stylization);
    egretAround = irradiance;
`,
  shade: /* wgsl */ `
    let h = normalize(l + s.view);
    let nl = max(dot(egretMapped, l), 0.0);
    let nv = max(dot(egretMapped, s.view), 0.0001);
    let gloss = egretGloss(dot(s.view, h), s.f0);
    let white = egretSpread(vec3f(dot(egretSmooth, l)));
    // The iris is a shallow bowl under a lens, which gathers the light on the side away from it.
    let bowl = normalize(egretSmooth - 0.45 * egretOut);
    let gather = 1.0 - $caustic * clamp(dot(egretOut, l), -1.0, 1.0);
    let iris = vec3f(max(dot(bowl, l), 0.0) * gather / (1.0 + $caustic) * smoothstep(-0.1, 0.15, dot(egretSmooth, l)));
    let light = egretTone(mix(white, iris, egretIris) * lightVisible, vec3f($shadowEdge * 0.7));
    let shine = egretGgx(max(dot(egretMapped, h), 0.0), nl, nv, s.roughness * s.roughness) * gloss * nl * lightVisible;
    return (s.albedo * egretUnder * light + shine) * radiance;
`,
  lit: /* wgsl */ `
    {
        // Two windows that are always there, mirrored where the cornea would mirror them. They follow the light there is.
        let mirrored = (frame.view * vec4f(reflect(-s.view, egretMapped), 0.0)).xyz;
        let large = smoothstep(0.952, 0.968, dot(mirrored, vec3f(-0.4082, 0.5443, 0.7328)));
        let small = smoothstep(0.991, 0.996, dot(mirrored, vec3f(0.4364, -0.3491, 0.8292)));
        let strength = $catchlight * mix(0.5, 1.0, $stylization) * (large + 0.6 * small) * egretIris;
        let bright = max(max(egretAround.r, egretAround.g), egretAround.b) + 0.35 * max(max(color.r, color.g), color.b);
        color = mix(color, vec3f(min(2.0 * bright, 4.0)), clamp(strength, 0.0, 1.0));
    }
`
});

// ---------------------------------------------------------------------------------------------------------- Silk
const silk = (threadMap: boolean): Record<string, string> => ({
  declare:
    COMMON +
    /* wgsl */ `
var<private> egretAlong: vec3f = vec3f(1.0, 0.0, 0.0);
var<private> egretThread: vec3f = vec3f(1.0, 0.0, 1.0);
var<private> egretVeil: f32 = 0.0;                  // what the sheen keeps from the cloth under it
// The share of light from all round that the sheen gives back, fitted to the integral of its lobe.
fn egretSheenShare(nv: f32, rough: f32) -> f32 {
    let x = 1.0 - clamp(nv, 0.0, 1.0);
    return clamp(SHEEN_FIT, 0.0, 1.0);
}
`,
  base: threadMap
    ? `    egretThread = textureSample(threadMap, ${SAMPLER}, input.uv).rgb * vec3f(2.0, 2.0, 1.0) - vec3f(1.0, 1.0, 0.0);\n`
    : '    egretThread = vec3f(1.0, 0.0, 1.0);\n',
  surface:
    NORMALS +
    threads(
      'vec2f(egretThread.x * cos($threadAngle) - egretThread.y * sin($threadAngle), egretThread.x * sin($threadAngle) + egretThread.y * cos($threadAngle))'
    ) +
    /* wgsl */ `
    {
        let nv = clamp(dot(s.normal, s.view), 0.0, 1.0);
        // Warp and weft of two colours: which of them shows turns with the view along the threads.
        let along = dot(egretAlong, s.view);
        s.albedo = mix(s.albedo, s.albedo * $secondColor, $changeable * smoothstep(0.03, 0.55, along * along + 0.5 * (1.0 - nv) * (1.0 - nv)));
        s.f0 = mix(vec3f(0.045), 0.08 + 0.4 * s.albedo, $luster * egretThread.z);
        egretUnder = egretLeft(s.f0, s.roughness, nv);
        egretVeil = $sheen * egretThread.z * egretSheenShare(nv, $sheenRoughness);
    }
    if ($translucency > 0.0) {${sunBeyond('0.03')}    }
    s.normal = normalize(mix(egretMapped, egretMapped + 0.4 * s.view, 0.6 * $stylization));
`,
  irradiance: /* wgsl */ `
    irradiance *= mix(vec3f(1.0), $shadowColor, $stylization);
    diffuseAlbedo *= max(1.0 - egretVeil * max(max($sheenColor.r, $sheenColor.g), $sheenColor.b), 0.0);
    diffuseAlbedo += egretVeil * $sheenColor;
    {
        // Threads mirror in a fan across themselves.
        let facing = s.view - egretAlong * dot(egretAlong, s.view);
        s.normal = normalize(mix(egretMapped, facing / max(length(facing), 0.05), 0.5 * $anisotropy));
    }
`,
  prefiltered: '        s.normal = egretMapped;\n',
  declareColor: BEYOND,
  shade: /* wgsl */ `${FAR}
    let style = $stylization;
    let n = egretMapped;
    let cosine = dot(n, l);
    let nl = max(cosine, 0.0);
    let nv = max(dot(n, s.view), 0.0001);
    let h = normalize(l + s.view);
    let nh = max(dot(n, h), 0.0);
    let gloss = egretGloss(dot(s.view, h), s.f0);
    // Smooth along a thread, round across it: the highlight is drawn out across the threads.
    let across = cross(n, egretAlong);
    let aspect = sqrt(1.0 - 0.9 * $anisotropy);
    let a = s.roughness * s.roughness;
    let at = max(a * aspect, 0.002);
    let ab = min(a / aspect, 1.0);
    let th = dot(egretAlong, h) / at;
    let bh = dot(across, h) / ab;
    let d = th * th + bh * bh + nh * nh;
    let masking = nl * length(vec3f(at * dot(egretAlong, s.view), ab * dot(across, s.view), nv))
        + nv * length(vec3f(at * dot(egretAlong, l), ab * dot(across, l), nl));
    var streak = 1.0 / (at * ab * d * d) * 0.5 / max(masking, 0.0001);
    streak = mix(streak, 2.2 * smoothstep(0.7, 1.1, streak), style * 0.7);
    let inverse = 1.0 / $sheenRoughness;
    let fuzz = (2.0 + inverse) * pow(max(1.0 - nh * nh, 0.0), inverse * 0.5) * 0.5 / (4.0 * max(nl + nv - nl * nv, 0.0001));
    let most = max(max($sheenColor.r, $sheenColor.g), $sheenColor.b);
    let under = max(1.0 - egretVeil * most, 0.0);
    let light = egretTone(vec3f(nl * lightVisible), vec3f($shadowEdge * 0.8));
    let open = $translucency;
    var lit = under * (s.albedo * egretUnder * (light * (1.0 - 0.5 * open) + 0.5 * open * egretWrap(-cosine, 0.1) * far)
        + gloss * streak * nl * lightVisible)
        + $sheen * egretThread.z * $sheenColor * fuzz * nl * lightVisible;
    return egretEdge(lit, egretSmooth, s.view, l, lightVisible) * radiance;
`,
  lit: '    color = egretInk(color, egretSmooth, s.view);\n'
});

// Fitted by least squares to the lobe's integral over the half ball for roughness 0.2 to 1.
const SHEEN_FIT =
  'exp(dot(vec3f(1.0, rough, 1.0 / rough), vec3f(-1.7153, 0.1707, -0.4432) + x * (vec3f(1.3637, -0.4378, 1.2281) ' +
  '+ x * (vec3f(-1.0319, 0.2337, -1.2478) + x * vec3f(0.984, -0.1477, 0.5465)))))';

/** Puts the places of the parameters in for their names. */
function resolve(kind: CharacterKind3D, text: string): string {
  const parameters: Readonly<Record<string, CharacterParameter3D>> = CHARACTER_PARAMETERS_3D[kind];
  const head = CHARACTER_HEAD_AT_3D / 4;
  const vector = (at: number): string => `${BLOCK}[${at >> 2}]`;
  return text.replaceAll('SHEEN_FIT', SHEEN_FIT).replace(/\$(\w+)/g, (_, name: string) => {
    if (name === 'headRight') return `${BLOCK}[${head}].xyz`;
    if (name === 'headUp') return `${BLOCK}[${head + 1}].xyz`;
    if (name === 'headForward') return `${BLOCK}[${head + 2}].xyz`;
    if (name === 'headCenter') return `vec3f(${BLOCK}[${head}].w, ${BLOCK}[${head + 1}].w, ${BLOCK}[${head + 2}].w)`;
    const parameter = parameters[name]!;
    return vector(parameter.at) + (typeof parameter.value === 'number' ? '.' + 'xyzw'[parameter.at & 3] : '.xyz');
  });
}

const programs = new Map<string, ShaderExtension3D>();
/** The program of a kind with the maps it has. Materials alike in both share one. */
export function characterProgram3D(kind: CharacterKind3D, maps: readonly string[]): ShaderExtension3D {
  const has = (name: string): boolean => maps.includes(name),
    present = CHARACTER_TEXTURES_3D[kind].filter(has);
  const key = ['character', kind, ...present].join('-');
  let program = programs.get(key);
  if (!program) {
    const pieces =
      kind === 'skin'
        ? skin(has('thicknessMap'), has('faceShadowMap'))
        : kind === 'hair'
          ? hair(has('directionMap'), has('strandMap'))
          : kind === 'eye'
            ? eye()
            : silk(has('threadMap'));
    program = defineShaderExtension3D({
      key,
      feature: 'character' + kind[0]!.toUpperCase() + kind.slice(1),
      wgsl: Object.fromEntries(Object.entries(pieces).map(([slot, text]) => [slot, resolve(kind, text)])),
      textures: present.map(name => ({ name, kind: '2d' as const })),
      uniforms: CHARACTER_FLOATS_3D,
      needs: kind === 'hair' || kind === 'silk' ? ['uv', 'tangent'] : ['uv']
    });
    programs.set(key, program);
  }
  return program;
}
