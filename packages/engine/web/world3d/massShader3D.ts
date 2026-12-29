// SPDX-License-Identifier: Apache-2.0
// WGSL that places the instances of a mass, dithers neighbouring levels into each other, and draws an impostor. The
// pieces go into the slots of the shader generator. The dither is interleaved gradient noise (J. Jimenez, 2014).

/** Pieces for the slots of the shader generator, as `defineShaderExtension3D` takes them. */
interface ShaderPieces3D {
  readonly key: string;
  readonly order: number;
  readonly wgsl: Readonly<Record<string, string>>;
  readonly textures?: readonly { readonly name: string; readonly kind: '2d' }[];
  readonly uniforms?: number;
  readonly needs?: readonly ('normal' | 'uv' | 'tangent' | 'instance')[];
  readonly drawData?: readonly { readonly name: string; readonly type: string }[];
}

/** Reads a row of `packMassRow3D`. `massOwn` is a number from 0 to 1 of the instance, `massLook` its four bytes. */
export const MASS_ROW_WGSL_3D = /* wgsl */ `
var<private> massLook: vec4f = vec4f(1.0);
var<private> massOwn: f32 = 0.0;
var<private> massShare: f32 = 0.0;
fn egretMassTurn(q: vec4f, v: vec3f) -> vec3f {
    let t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}
fn egretMassPlace(index: u32) -> mat4x4f {
    let place = bitcast<vec4f>(massRows[index * 2u]);
    let rest = massRows[index * 2u + 1u];
    let q = normalize(vec4f(unpack2x16snorm(rest.x), unpack2x16snorm(rest.y)));
    let last = unpack2x16snorm(rest.w);
    massLook = unpack4x8unorm(rest.z);
    massShare = last.x;
    massOwn = last.y;
    return mat4x4f(vec4f(egretMassTurn(q, vec3f(place.w, 0.0, 0.0)), 0.0), vec4f(egretMassTurn(q, vec3f(0.0, place.w, 0.0)), 0.0),
        vec4f(egretMassTurn(q, vec3f(0.0, 0.0, place.w)), 0.0), vec4f(place.xyz, 1.0));
}
`;

/**
 * Which pixels a level gives up. Above 0 it is leaving and loses the pixels whose share lies below; below 0 it is
 * coming in and has only those, so the two together cover every pixel once.
 */
export const MASS_FADE_WGSL_3D = /* wgsl */ `
fn egretMassHidden(pixel: vec2f, fade: f32) -> bool {
    let share = fract(52.9829189 * fract(dot(floor(pixel), vec2f(0.06711056, 0.00583715))));
    if (fade > 0.0) { return share < fade; }
    return share >= -fade;
}
`;

const PLACE = /* wgsl */ `
    let placed = egretMassPlace(input.instanceIndex);
    model = model * placed;
    // Every instance keeps its proportions, so its turn serves normals too; the length is put right later.
    normalMatrix = normalMatrix * mat3x3f(placed[0].xyz, placed[1].xyz, placed[2].xyz);
    world = model * vec4f(position, 1.0);
`;
const ROWS = Object.freeze([Object.freeze({ name: 'massRows', type: 'array<vec4u>' })]);

/** Instances that stand wholly at one level: nothing is added to the fragment stage. */
export const MASS_SHADER_3D: ShaderPieces3D = Object.freeze({
  key: 'mass',
  order: -100,
  wgsl: Object.freeze({ declare: MASS_ROW_WGSL_3D, vertexWorld: PLACE }),
  needs: Object.freeze(['instance'] as const),
  drawData: ROWS
});
/** Instances between two levels. */
export const MASS_FADING_SHADER_3D: ShaderPieces3D = Object.freeze({
  key: 'mass-fading',
  order: -100,
  wgsl: Object.freeze({
    declare: MASS_ROW_WGSL_3D + MASS_FADE_WGSL_3D,
    varyings: '    @location(10) @interpolate(flat) massFade: f32,',
    vertexWorld: PLACE,
    vertexOutput: '    output.massFade = massShare;\n',
    depth: '    if (egretMassHidden(input.clip.xy, input.massFade)) { discard; }\n'
  }),
  needs: Object.freeze(['instance'] as const),
  drawData: ROWS
});

/**
 * The impostor. Lengths are in radii of the model's sphere and directions in the model's own space, so that turning
 * and scaling an instance changes nothing here. `extensionParams[0]` is centre and radius, `[1].x` the grid and
 * `[1].y` one texel as a share of a picture.
 */
export const IMPOSTOR_WGSL_3D = /* wgsl */ `
var<private> impostorAt: vec3f;
var<private> impostorEye: vec3f;
var<private> impostorCell: vec4f;
var<private> impostorColor: vec4f;
var<private> impostorNormal: vec3f;
var<private> impostorHeight: f32 = 0.0;
var<private> impostorRead: bool = false;

// Where the viewer is, or, for parallel light and views, a point far out along the way they look.
fn egretImpostorViewer(center: vec3f, radius: f32) -> vec3f {
    let back = vec3f(frame.view[0].z, frame.view[1].z, frame.view[2].z);
    let sides = vec3f(frame.viewProjection[0].w, frame.viewProjection[1].w, frame.viewProjection[2].w);
    if (dot(sides, sides) == 0.0) { return center + back * radius * 1000.0; }
    let away = frame.view[3].xyz;
    return -vec3f(dot(frame.view[0].xyz, away), dot(frame.view[1].xyz, away), dot(frame.view[2].xyz, away));
}
// The place of a corner in the world; the values for the fragment stage are left in the private variables.
fn egretImpostorCorner(place: mat4x4f, corner: vec2f) -> vec3f {
    let size = length(place[1].xyz);
    let center = (place * vec4f(extensionParams[0].xyz, 1.0)).xyz;
    let radius = extensionParams[0].w * size;
    let viewer = egretImpostorViewer(center, radius);
    let distance = max(length(viewer - center), radius * 1.05);
    let toward = normalize(viewer - center);
    var right = vec3f(toward.z, 0.0, -toward.x);
    if (dot(right, right) < 1.0e-8) { right = vec3f(1.0, 0.0, 0.0); }
    right = normalize(right);
    let up = cross(toward, right);
    // Seen from near, a sphere hides more than its own circle.
    let ratio = radius / distance;
    let offset = (right * corner.x + up * corner.y) / sqrt(1.0 - ratio * ratio);
    let turn = transpose(mat3x3f(place[0].xyz, place[1].xyz, place[2].xyz) * (1.0 / size));
    impostorAt = turn * offset;
    impostorEye = turn * (toward * distance / radius);
    // The grid of directions is an octahedron's upper half laid flat; from below, the pictures at its rim are shown.
    var view = turn * toward;
    view.y = max(view.y, 0.0);
    view = view / max(abs(view.x) + view.y + abs(view.z), 1.0e-6);
    let last = extensionParams[1].x - 1.0;
    let at = clamp(vec2f(view.x + view.z, view.x - view.z) * 0.5 + 0.5, vec2f(0.0), vec2f(1.0)) * last;
    let cell = min(floor(at), vec2f(last - 1.0));
    impostorCell = vec4f(cell, at - cell);
    return center + offset * radius;
}
struct ImpostorPicture {
    color: vec4f,
    normal: vec3f,
    height: f32,
}
fn egretImpostorPicture(cell: vec2f, dx: vec2f, dy: vec2f) -> ImpostorPicture {
    let grid = extensionParams[1].x;
    let p = cell / (grid - 1.0) * 2.0 - 1.0;
    let flat = vec2f(p.x + p.y, p.x - p.y) * 0.5;
    let d = normalize(vec3f(flat.x, max(0.0, 1.0 - abs(flat.x) - abs(flat.y)), flat.y));
    var r = vec3f(1.0, 0.0, 0.0);
    let level = length(d.xz);
    if (level > 1.0e-4) { r = vec3f(d.z, 0.0, -d.x) / level; }
    let u = cross(d, r);
    // Follow the line of sight to the plane of the picture, then to the height the picture has there, so that the
    // three pictures show one leaf at one place.
    let ray = impostorAt - impostorEye;
    let fall = min(dot(ray, d), -1.0e-3);
    let start = dot(impostorEye, d);
    let edge = 0.5 - extensionParams[1].y;
    var hit = impostorEye + ray * (-start / fall);
    var uv = vec2f(dot(hit, r), -dot(hit, u)) * 0.5;
    let tile = cell + 0.5;
    let first = textureSampleGrad(impostorNormals, extensionSampler, (tile + clamp(uv, vec2f(-edge), vec2f(edge))) / grid, dx, dy);
    hit = impostorEye + ray * ((first.a * 2.0 - 1.0 - start) / fall);
    uv = vec2f(dot(hit, r), -dot(hit, u)) * 0.5;
    var picture: ImpostorPicture;
    let place = (tile + clamp(uv, vec2f(-edge), vec2f(edge))) / grid;
    picture.color = textureSampleGrad(impostorColors, extensionSampler, place, dx, dy);
    let second = textureSampleGrad(impostorNormals, extensionSampler, place, dx, dy);
    picture.normal = second.xyz * 2.0 - 1.0;
    picture.height = dot(hit, impostorEye) / max(length(impostorEye), 1.0e-6);
    return picture;
}
// Blend the three pictures around the view. The derivatives are of the place on the quad, taken by the caller.
fn egretImpostorRead(dx: vec3f, dy: vec3f) {
    if (impostorRead) { return; }
    impostorRead = true;
    let scale = 0.5 / extensionParams[1].x;
    let gx = vec2f(length(dx) * scale, 0.0);
    let gy = vec2f(0.0, length(dy) * scale);
    let cell = impostorCell.xy;
    let f = impostorCell.zw;
    let side = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), f.x > f.y);
    let a = egretImpostorPicture(cell, gx, gy);
    let b = egretImpostorPicture(cell + side, gx, gy);
    let c = egretImpostorPicture(cell + 1.0, gx, gy);
    let shares = vec3f(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y)) * vec3f(a.color.a, b.color.a, c.color.a);
    let total = shares.x + shares.y + shares.z;
    let part = shares / max(total, 1.0e-5);
    impostorColor = vec4f(a.color.rgb * part.x + b.color.rgb * part.y + c.color.rgb * part.z, total);
    impostorNormal = a.normal * part.x + b.normal * part.y + c.normal * part.z;
    impostorHeight = a.height * part.x + b.height * part.y + c.height * part.z;
}
`;

/** An impostor on the quad of `Impostor3D.geometry`, placed by one of the two pieces above. */
export const IMPOSTOR_SHADER_3D: ShaderPieces3D = Object.freeze({
  key: 'impostor',
  order: -50,
  wgsl: Object.freeze({
    declare: IMPOSTOR_WGSL_3D,
    varyings:
      '    @location(11) impostorAt: vec3f,\n    @location(12) @interpolate(flat) impostorEye: vec3f,\n    @location(13) @interpolate(flat) impostorCell: vec4f,',
    vertexWorld: '    world = vec4f(egretImpostorCorner(model, position.xy), 1.0);\n',
    vertexOutput:
      '    output.impostorAt = impostorAt;\n    output.impostorEye = impostorEye;\n    output.impostorCell = impostorCell;\n    output.tangent = vec4f(model[0].xyz, output.tangent.w);\n    output.normal = model[1].xyz;\n',
    base: /* wgsl */ `
    impostorAt = input.impostorAt;
    impostorEye = input.impostorEye;
    impostorCell = input.impostorCell;
    egretImpostorRead(dpdx(input.impostorAt), dpdy(input.impostorAt));
    base = vec4f(base.rgb * impostorColor.rgb, base.a);
`,
    depth: /* wgsl */ `
    let impostorDx = dpdx(input.impostorAt);
    let impostorDy = dpdy(input.impostorAt);
    impostorAt = input.impostorAt;
    impostorEye = input.impostorEye;
    impostorCell = input.impostorCell;
    egretImpostorRead(impostorDx, impostorDy);
    if (impostorColor.a < extensionParams[1].z) { discard; }
`,
    normal: /* wgsl */ `
    let impostorX = normalize(input.tangent.xyz);
    let impostorY = normalize(input.normal);
    n = normalize(impostorX * impostorNormal.x + impostorY * impostorNormal.y + cross(impostorX, impostorY) * impostorNormal.z);
`
  }),
  textures: Object.freeze([
    Object.freeze({ name: 'impostorColors', kind: '2d' as const }),
    Object.freeze({ name: 'impostorNormals', kind: '2d' as const })
  ]),
  uniforms: 8,
  needs: Object.freeze([] as const)
});
