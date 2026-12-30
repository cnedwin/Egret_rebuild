// SPDX-License-Identifier: Apache-2.0
// Shader text of layered ground: up to sixteen layers chosen by weight maps, blended by their heights, projected from
// three sides where the ground is steep, broken up so that tiles do not show, then snowed on and wetted.
//
// Published work this follows, written anew here:
//   surface gradients for summing bumps from several projections: M. Mikkelsen, "Surface Gradient-Based Bump Mapping
//   Framework", JCGT 9(3), 2020; darkening of wet porous ground: S. Lagarde, "Physically based wet surfaces", 2013;
//   two offset copies chosen by a slow noise against repetition: I. Quilez, "Texture repetition", 2015.
import { defineShaderExtension3D } from './MaterialExtension3D.js';
import type { ShaderExtension3D } from './MaterialExtension3D.js';

/** Rows of four floats in the uniforms of layered ground, as this text reads them. */
export const TERRAIN_LAYER_UNIFORMS_3D = Object.freeze({
  /** Number of layers; the steepness where the side projections start and where they are full; slow shade changes. */
  options: 0,
  /** Scale and offset from world x and z to the weight map. */
  area: 1,
  /** Texels across and down; 1 when `area` is used rather than the mesh's coordinates; 1 to hide repetition. */
  weightMap: 2,
  /** Linear snow colour; how much water can stand. */
  snow: 3,
  /** One row a layer: repeats per metre, blend depth, bump strength, roughness scale. */
  layers: 4
} as const);
const AT = TERRAIN_LAYER_UNIFORMS_3D;

const row = (index: number | string): string => 'extensionParams[' + index + ']';

/**
 * Functions and structures of layered ground. The entry is
 * `egretGround(world, uv, normal, dpx, dpy, duvx, duvy, weather)`; `weather` holds wetness and snow, both 0 to 1.
 */
function groundWgsl(): string {
  let choose = '';
  for (let page = 0; page < 4; page++) {
    // Channels past the last layer count for nothing: painted pages hold anything there, as an alpha of 255.
    let text = `page = textureSampleLevel(groundWeights, extensionSampler, at, ${page}, level) * step(vec4f(${page * 4}.5, ${page * 4 + 1}.5, ${page * 4 + 2}.5, ${page * 4 + 3}.5), vec4f(options.x)); total += dot(page, vec4f(1.0));`;
    for (let c = 0; c < 4; c++) text += ` egretGroundRank(&w, &id, page.${'xyzw'[c]}, ${page * 4 + c}.0);`;
    choose += page === 0 ? `    ${text}\n` : `    if (options.x > ${page * 4}.5) { ${text} }\n`;
  }
  // Written out for each of the three layers: arrays indexed in a loop cost more than the pictures on some hardware.
  let look = '',
    feel = '';
  for (const [i, c] of ['x', 'y', 'z'].entries()) {
    look += /* wgsl */ `
    let layer${i} = i32(id.${c});
    let about${i} = ${row(`${AT.layers} + layer${i}`)};
    var copies${i}: EgretGroundCopies;
    var color${i} = vec4f(0.0);
    // Seen from afar the stones along a border are smaller than a pixel, and their average is an even fade.
    depth.${c} = mix(about${i}.y, 1.0, smoothstep(0.03, 0.25, reach * about${i}.x));
    // At full height a layer scores 1.2 times its share; one that would still be covered entirely is not read.
    if (share.${c} * 1.2 > max(score.x, score.y) * (1.0 - depth.${c})) {
        color${i} = egretGroundLook(layer${i}, about${i}.x, sides, p, px, py, &copies${i});
        score.${c} = share.${c} * (color${i}.a + 0.2);
    }`;
    feel += /* wgsl */ `
    if (cover.${c} > 0.0) {
        ground.albedo += color${i}.rgb * cover.${c};
        height += color${i}.a * cover.${c};
        var matter = vec2f(0.9, 1.0);
        if (cover.${c} > 0.004) {
            matter = vec2f(0.0);
            lean += egretGroundFeel(layer${i}, about${i}, p, px, py, copies${i}, &matter) * cover.${c};
            matter.x *= about${i}.w;
        }
        ground.roughness += matter.x * cover.${c};
        ground.occlusion += matter.y * cover.${c};
    }`;
  }
  return /* wgsl */ `
struct EgretGround {
    albedo: vec3f,
    roughness: f32,
    normal: vec3f,
    occlusion: f32,
}
// Value noise, its four corners hashed at once. The lattice repeats after 1024 cells, which keeps the hash exact.
fn egretGroundNoise(p: vec2f) -> f32 {
    let whole = floor(p);
    let part = p - whole;
    let ease = part * part * (3.0 - 2.0 * part);
    let near = whole - floor(whole / 1024.0) * 1024.0;
    let far = (near + 1.0) * step(near, vec2f(1022.5));
    let x = fract(vec4f(near.x, far.x, near.x, far.x) * 0.1031);
    let y = fract(vec4f(near.y, near.y, far.y, far.y) * 0.1031);
    let mixed = x * (y + 33.33) + y * (x + 33.33) + x * (x + 33.33);
    let corner = fract((x + y + 2.0 * mixed) * (x + mixed));
    let row = mix(corner.xz, corner.yw, ease.x);
    return mix(row.x, row.y, ease.y);
}
// Keeps the four strongest weights in falling order, without a branch.
fn egretGroundRank(w: ptr<function, vec4f>, id: ptr<function, vec4f>, weight: f32, layer: f32) {
    let below = vec4f(weight) > *w;
    let moved = vec4<bool>(false, below.xyz);
    *id = select(*id, select(vec4f(layer), (*id).xxyz, moved), below);
    *w = select(*w, select(vec4f(weight), (*w).xxyz, moved), below);
}
// Coordinates of a projection: from above for 1, along x for 0 and along z for 2. Pictures stand upright on walls.
fn egretGroundPlane(axis: i32, v: vec3f) -> vec2f {
    if (axis == 1) { return v.xz; }
    return vec2f(select(v.x, v.z, axis == 0), -v.y);
}
// Where one of the shifted copies of a layer starts.
fn egretGroundShift(copy: f32, layer: i32) -> vec2f {
    let key = copy * 0.7548777 + f32(layer) * 0.3819660;
    return fract(vec2f(key, key * 1.6180340 + copy * 0.5698403));
}
// What a pixel shows of a layer, one number for each projection: how much of it, its first copy, and how much of the next.
struct EgretGroundCopies {
    sides: vec3f,
    first: vec3f,
    next: vec3f,
}
fn egretGroundCopy(layer: i32, at: vec2f) -> vec2f {
    if (${row(AT.weightMap)}.w < 0.5) { return vec2f(0.0); }
    let k = egretGroundNoise(at * 0.31 + vec2f(f32(layer) * 5.3, 0.0)) * 7.0;
    let copy = floor(k);
    let t = smoothstep(0.34, 0.66, k - copy);
    // Past the change the next copy is the only one, and is named first so that it is read once.
    return select(vec2f(copy, t), vec2f(copy + 1.0, 0.0), t >= 1.0);
}
// Colour and height from one side. Where two copies meet, the one that stands higher covers the other.
fn egretGroundColor(layer: i32, at: vec2f, gx: vec2f, gy: vec2f, copy: ptr<function, vec2f>) -> vec4f {
    let t = (*copy).y;
    let a = textureSampleGrad(groundColors, extensionSampler, at + egretGroundShift((*copy).x, layer), layer, gx, gy);
    let standing = (1.0 - t) * (a.a + 0.15);
    // The next copy cannot show here however high it stands, so it is not read.
    if (t * 1.15 <= standing * 0.6) { (*copy).y = 0.0; return a; }
    let b = textureSampleGrad(groundColors, extensionSampler, at + egretGroundShift((*copy).x + 1.0, layer), layer, gx, gy);
    let score = vec2f(standing, t * (b.a + 0.15));
    let cover = max(score - max(score.x, score.y) * 0.6, vec2f(0.0));
    let next = cover.y / (cover.x + cover.y);
    (*copy).y = next;
    return mix(a, b, next);
}
fn egretGroundSurface(layer: i32, at: vec2f, gx: vec2f, gy: vec2f, first: f32, next: f32) -> vec4f {
    var a = vec4f(0.0);
    if (next < 1.0) { a = textureSampleGrad(groundSurfaces, extensionSampler, at + egretGroundShift(first, layer), layer, gx, gy); }
    if (next <= 0.0) { return a; }
    return mix(a, textureSampleGrad(groundSurfaces, extensionSampler, at + egretGroundShift(first + 1.0, layer), layer, gx, gy), next);
}
// The pictures are projected from above, and on steep ground along x and along z; there they stand upright. Where two
// projections meet the one that stands higher covers the other, or their patterns would show through each other.
fn egretGroundLook(layer: i32, scale: f32, sides: vec3f, p: vec3f, px: vec3f, py: vec3f, copies: ptr<function, EgretGroundCopies>) -> vec4f {
    var above = vec4f(0.0);
    var alongX = vec4f(0.0);
    var alongZ = vec4f(0.0);
    var score = vec3f(0.0);
    if (sides.y > 0.0) {
        var copy = egretGroundCopy(layer, p.xz * scale);
        above = egretGroundColor(layer, p.xz * scale, px.xz * scale, py.xz * scale, &copy);
        score.y = sides.y * (above.a + 0.2);
        (*copies).first.y = copy.x;
        (*copies).next.y = copy.y;
    }
    if (sides.x > 0.0) {
        var copy = egretGroundCopy(layer, p.zy * scale);
        alongX = egretGroundColor(layer, p.zy * scale, px.zy * scale, py.zy * scale, &copy);
        score.x = sides.x * (alongX.a + 0.2);
        (*copies).first.x = copy.x;
        (*copies).next.x = copy.y;
    }
    if (sides.z > 0.0) {
        var copy = egretGroundCopy(layer, p.xy * scale);
        alongZ = egretGroundColor(layer, p.xy * scale, px.xy * scale, py.xy * scale, &copy);
        score.z = sides.z * (alongZ.a + 0.2);
        (*copies).first.z = copy.x;
        (*copies).next.z = copy.y;
    }
    var cover = max(score - max(score.x, max(score.y, score.z)) * 0.6, vec3f(0.0));
    cover /= cover.x + cover.y + cover.z;
    (*copies).sides = cover;
    return alongX * cover.x + above * cover.y + alongZ * cover.z;
}
// Adds a layer's roughness and occlusion to \`matter\` and returns how far its bumps lean along the ground.
fn egretGroundFeel(layer: i32, about: vec4f, p: vec3f, px: vec3f, py: vec3f, copies: EgretGroundCopies, matter: ptr<function, vec2f>) -> vec3f {
    let scale = about.x;
    let sides = copies.sides;
    var lean = vec3f(0.0);
    if (sides.y > 0.0) {
        let s = egretGroundSurface(layer, p.xz * scale, px.xz * scale, py.xz * scale, copies.first.y, copies.next.y);
        let tilt = s.xy * 2.0 - 1.0;
        let bump = tilt * (sides.y * inverseSqrt(max(1.0 - dot(tilt, tilt), 0.04)));
        // Green points up the picture: toward -z from above, toward +y on a wall.
        lean = vec3f(bump.x, 0.0, -bump.y);
        *matter += s.ba * sides.y;
    }
    if (sides.x > 0.0) {
        let s = egretGroundSurface(layer, p.zy * scale, px.zy * scale, py.zy * scale, copies.first.x, copies.next.x);
        let tilt = s.xy * 2.0 - 1.0;
        let bump = tilt * (sides.x * inverseSqrt(max(1.0 - dot(tilt, tilt), 0.04)));
        lean += vec3f(0.0, bump.y, bump.x);
        *matter += s.ba * sides.x;
    }
    if (sides.z > 0.0) {
        let s = egretGroundSurface(layer, p.xy * scale, px.xy * scale, py.xy * scale, copies.first.z, copies.next.z);
        let tilt = s.xy * 2.0 - 1.0;
        let bump = tilt * (sides.z * inverseSqrt(max(1.0 - dot(tilt, tilt), 0.04)));
        lean += vec3f(bump.x, bump.y, 0.0);
        *matter += s.ba * sides.z;
    }
    return lean * about.z;
}
fn egretGround(world: vec3f, uv: vec2f, n: vec3f, dpx: vec3f, dpy: vec3f, duvx: vec2f, duvy: vec2f, weather: vec2f) -> EgretGround {
    let options = ${row(AT.options)};
    let area = ${row(AT.area)};
    let map = ${row(AT.weightMap)};
    // The outermost texels of a weight map lie on the border itself, so maps of neighbouring tiles meet.
    let placed = map.z > 0.5;
    let across = clamp(select(uv, world.xz * area.xy + area.zw, placed), vec2f(0.0), vec2f(1.0));
    let inside = (map.xy - 1.0) / map.xy;
    let ax = select(duvx, dpx.xz * area.xy, placed) * map.xy;
    let ay = select(duvy, dpy.xz * area.xy, placed) * map.xy;
    // The sampler repeats, so near a border a smaller level would mix in the opposite side of the land. Half a texel of
    // the smallest level read is kept clear of it, which takes a level chosen here rather than by the sampler.
    let level = clamp(0.25 * log2(max(dot(ax, ax) * dot(ay, ay), 1.0)), 0.0, f32(textureNumLevels(groundWeights) - 1));
    let clear = 0.5 / vec2f(textureDimensions(groundWeights, i32(ceil(level))));
    let at = clamp(across * inside + 0.5 / map.xy, clear, 1.0 - clear);
    var w = vec4f(0.0);
    var id = vec4f(0.0);
    var total = 0.0;
    var page: vec4f;
${choose}    if (total < 0.002) { w = vec4f(1.0, 0.0, 0.0, 0.0); id = vec4f(0.0); total = 1.0; }

    // Steepness as 1 - normal.y. From above only on gentle ground, from up to three sides on steep ground.
    let steep = smoothstep(options.y, options.z, 1.0 - n.y);
    var sides = max(abs(n) - 0.25, vec3f(0.0));
    sides *= sides;
    sides = mix(vec3f(0.0, 1.0, 0.0), sides / (sides.x + sides.y + sides.z), steep);
    sides = max(sides - 0.05, vec3f(0.0));
    sides /= sides.x + sides.y + sides.z;
    // Three layers on gentle ground, two on steep. Taking off the first weight left out fades a layer before it is
    // replaced by another, so none pops in.
    var share = max(w.xyz - mix(w.w, w.z, steep), vec3f(0.0));
    share = max(share / max(share.x + share.y + share.z, 0.0001 * total) - 0.01, vec3f(0.0));
    if (share.x <= 0.0) { share = vec3f(1.0, 0.0, 0.0); }

    // Rows run down a picture, so height runs against them on walls.
    let p = world * vec3f(1.0, -1.0, 1.0);
    // Frames that are gathered into one picture read finer levels, by mipBias().
    let finer = exp2(mipBias());
    let px = dpx * vec3f(finer, -finer, finer);
    let py = dpy * vec3f(finer, -finer, finer);
    let reach = max(length(px), length(py));
    var score = vec3f(0.0);
    var depth = vec3f(1.0);
${look}
    // The layer that stands highest wins; \`depth\` is how far below it another one still shows.
    let top = max(score.x, max(score.y, score.z));
    var cover = max(score - top * (1.0 - depth), vec3f(0.0)) * step(vec3f(0.000001), share);
    cover /= cover.x + cover.y + cover.z;

    var ground: EgretGround;
    var height = 0.0;
    // How far the bumps lean, as a vector along the ground, summed over layers and projections.
    var lean = vec3f(0.0);
${feel}    // Slow changes of shade from ten to a hundred and fifty metres hide what repeats when seen from afar.
    let slow = egretGroundNoise(world.xz * 0.0067 + 3.7);
    let middle = egretGroundNoise(world.xz * 0.029 + 11.3);
    let small = egretGroundNoise(world.xz * 0.11 + 27.1);
    let shade = (slow * 0.45 + middle * 0.35 + small * 0.2 - 0.5) * 2.0;
    ground.albedo *= 1.0 + options.w * (shade + vec3f(0.35, 0.0, -0.45) * (middle - 0.5) * 2.0);

    let snowTint = ${row(AT.snow)};
    let up = n.y;
    var snow = 0.0;
    if (weather.y > 0.0) {
        // Hollows fill first and drifts differ from place to place. Cliffs stay bare but for ledges; on gentle ground
        // bumps count less, or gaps between blades would stay dark in deep snow.
        let leaning = mix(up, normalize(n + lean * 0.7).y, 0.25 + 0.4 * steep);
        let drift = clamp((small * 0.6 + middle * 0.4 - 0.25) * 2.0, 0.0, 1.0);
        let bare = height * 0.42 + drift * 0.48 + smoothstep(0.86, 0.4, leaning) * 1.5;
        snow = smoothstep(bare, bare + 0.3, weather.y * 1.22);
        let old = ground.albedo;
        ground.albedo = mix(old, snowTint.rgb * (0.96 + 0.06 * shade), snow);
        ground.roughness = mix(ground.roughness, 0.62, snow);
        ground.occlusion = mix(ground.occlusion, 1.0, snow * 0.8);
        lean *= 1.0 - 0.82 * snow;
        height = mix(height, 0.8, snow);
    }
    if (weather.x > 0.0) {
        let wet = weather.x * (1.0 - 0.75 * snow);
        let porous = clamp((ground.roughness - 0.35) / 0.55, 0.0, 1.0);
        ground.albedo *= mix(1.0, mix(0.9, 0.42, porous), wet);
        ground.roughness = mix(ground.roughness, max(ground.roughness * 0.42, 0.14), wet * (1.0 - 0.35 * height));
        // Water stands where the ground is level and low, first in the deepest hollows.
        let level = wet * wet * snowTint.w * smoothstep(0.955, 0.995, up) * smoothstep(0.48, 0.8, small * 0.65 + middle * 0.35);
        let water = smoothstep(0.0, 0.2, level * 1.4 - 0.12 - height * 0.8);
        ground.albedo *= 1.0 - 0.45 * water;
        ground.roughness = mix(ground.roughness, 0.05, water);
        ground.occlusion = mix(ground.occlusion, 1.0, water);
        lean *= 1.0 - 0.97 * water;
    }
    ground.normal = normalize(n + lean - n * dot(n, lean));
    return ground;
}
var<private> layeredGround: EgretGround;
`;
}

const terrainLayersProgram = (): ShaderExtension3D =>
  defineShaderExtension3D({
    key: 'terrainLayers',
    uniforms: (AT.layers + 16) * 4,
    textures: [
      { name: 'groundColors', kind: '2d-array' },
      { name: 'groundSurfaces', kind: '2d-array' },
      { name: 'groundWeights', kind: '2d-array' }
    ],
    needs: ['normal', 'uv'],
    wgsl: {
      declareColor: groundWgsl(),
      // The picture in `map` stands in for the layers where they are not drawn; here they take its place.
      base: `layeredGround = egretGround(input.worldPosition, input.uv, normalize(input.normal), dpx, dpy, duvx, duvy, frameExt.weather.xy);
        base = vec4f(layeredGround.albedo * material.color.rgb, base.a);`,
      normal: 'n = layeredGround.normal;',
      surface: `s.roughness = clamp(layeredGround.roughness * material.surface.y, 0.045, 1.0);
        occlusion *= layeredGround.occlusion;`
    }
  });
/** What layered ground adds to the shader of a standard material. One text serves any number of layers. */
export const TERRAIN_LAYERS_PROGRAM_3D: ShaderExtension3D = /* @__PURE__ */ terrainLayersProgram();
