// SPDX-License-Identifier: Apache-2.0
// WGSL that places the instances of a mass, dithers neighbouring levels into each other, and draws an impostor. The
// pieces go into the slots of the shader generator. The dither is interleaved gradient noise (J. Jimenez, 2014).

import { defineShaderExtension3D } from './MaterialExtension3D.js';
import type { ShaderExtension3D } from './MaterialExtension3D.js';

/** Reads a row of `packMassRow3D`. `massOwn` is a number from 0 to 1 of the instance, `massTint` its color. */
const ROW = /* wgsl */ `
var<private> massTint: vec3f = vec3f(1.0);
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
    // Kept as square roots, so that dark tints keep their steps.
    let tint = unpack4x8unorm(rest.z).xyz;
    massTint = tint * tint;
    massShare = last.x;
    massOwn = last.y;
    return mat4x4f(vec4f(egretMassTurn(q, vec3f(place.w, 0.0, 0.0)), 0.0), vec4f(egretMassTurn(q, vec3f(0.0, place.w, 0.0)), 0.0),
        vec4f(egretMassTurn(q, vec3f(0.0, 0.0, place.w)), 0.0), vec4f(place.xyz, 1.0));
}
`;

/**
 * Which pixels a level gives up. Above 0 it is leaving and loses the pixels whose share lies below; below 0 it is
 * coming in and has only those, so the two together cover every pixel once. Under temporal anti-aliasing the grain is
 * another each frame, and adds up to a blend of the two; a shadow map is drawn by another matrix and keeps its own.
 */
const FADE = /* wgsl */ `
fn egretMassHidden(pixel: vec2f, fade: f32) -> bool {
    let other = abs(frame.viewProjection[3].zw - frameExt.viewProjection[3].zw) + abs(frame.viewProjection[2].zw - frameExt.viewProjection[2].zw);
    let moving = any(frameExt.jitter.xy != vec2f(0.0)) && all(other < vec2f(0.0001));
    let turn = select(0.0, 5.588238 * (frameExt.time.z % 64.0), moving);
    let share = fract(52.9829189 * fract(dot(floor(pixel) + turn, vec2f(0.06711056, 0.00583715))));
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
    if (writesVelocity) { previousWorld = object.bind * placed * vec4f(position, 1.0); }
`;
// The material's own vertex hook has moved the model where the node stands; it is asked again where the instance does.
const HOOK = /* wgsl */ `
    world = vec4f(customVertex(world.xyz, position, normal, vertexUv, vertexColor), 1.0);
    if (writesVelocity) { previousWorld = vec4f(lastCustomVertex(previousWorld.xyz, position, normal, vertexUv, vertexColor), 1.0); }
`;
const TINT = '    output.color = vec4f(output.color.rgb * massTint, output.color.a);\n';

function massShader(fading: boolean, hook: boolean): ShaderExtension3D {
  return defineShaderExtension3D({
    key: 'mass' + (hook ? '-hook' : '') + (fading ? '-fading' : ''),
    order: -100,
    wgsl: {
      declare: fading ? ROW + FADE : ROW,
      vertexWorld: hook ? PLACE + HOOK : PLACE,
      // An instance wholly at one level adds nothing to the fragment stage.
      vertexOutput: fading ? TINT + '    output.massFade = massShare;\n' : TINT,
      ...(fading
        ? {
            varyings: '    @location(10) @interpolate(flat) massFade: f32,',
            depth: '    if (egretMassHidden(input.clip.xy, input.massFade)) { discard; }\n'
          }
        : {})
    },
    needs: ['instance'],
    drawData: [{ name: MASS_ROWS_3D, type: 'array<vec4u>' }],
    moves: true
  });
}
/** The name the storage of the rows goes by. */
export const MASS_ROWS_3D = 'massRows';
const massShaders = (): readonly ShaderExtension3D[] =>
  Object.freeze([massShader(false, false), massShader(true, false), massShader(false, true), massShader(true, true)]);
/** Places the instances of a mass. By 1 for instances between two levels, and 2 for a material with a vertex hook. */
export const MASS_SHADERS_3D: readonly ShaderExtension3D[] = /* @__PURE__ */ massShaders();

/**
 * The impostor. Lengths are in radii of the model's sphere and directions in the model's own space, so that turning
 * and scaling an instance changes nothing here. `extensionParams[0]` is centre and radius, `[1].x` the grid and
 * `[1].y` one texel as a share of a picture.
 */
const IMPOSTOR = /* wgsl */ `
var<private> impostorAt: vec3f;
// From the middle to the viewer in radii, and the radius in the world.
var<private> impostorEye: vec4f;
var<private> impostorCell: vec4f;
var<private> impostorColor: vec4f;
var<private> impostorNormal: vec3f;
var<private> impostorHeight: f32 = 0.0;
var<private> impostorPlace: vec3f;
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
    // A hidden instance has no size; it stays a point.
    let size = max(length(place[1].xyz), 1.0e-9);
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
    impostorEye = vec4f(turn * (toward * distance / radius), radius);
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
    let eye = impostorEye.xyz;
    let ray = impostorAt - eye;
    let fall = min(dot(ray, d), -1.0e-3);
    let start = dot(eye, d);
    let edge = 0.5 - extensionParams[1].y;
    var hit = eye + ray * (-start / fall);
    var uv = vec2f(dot(hit, r), -dot(hit, u)) * 0.5;
    let tile = cell + 0.5;
    let first = textureSampleGrad(impostorNormals, extensionSampler, (tile + clamp(uv, vec2f(-edge), vec2f(edge))) / grid, dx, dy);
    hit = eye + ray * ((first.a * 2.0 - 1.0 - start) / fall);
    uv = vec2f(dot(hit, r), -dot(hit, u)) * 0.5;
    var picture: ImpostorPicture;
    let place = (tile + clamp(uv, vec2f(-edge), vec2f(edge))) / grid;
    picture.color = textureSampleGrad(impostorColors, extensionSampler, place, dx, dy);
    let second = textureSampleGrad(impostorNormals, extensionSampler, place, dx, dy);
    picture.normal = second.xyz * 2.0 - 1.0;
    picture.height = dot(hit, eye) / max(length(eye), 1.0e-6);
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

const READ = /* wgsl */ `
    let impostorDx = dpdx(input.impostorAt);
    let impostorDy = dpdy(input.impostorAt);
    impostorAt = input.impostorAt;
    impostorEye = input.impostorEye;
    impostorCell = input.impostorCell;
    egretImpostorRead(impostorDx, impostorDy);
`;
/** Its key, by which WebGL2 knows a material with it: the program itself comes along with the impostor only. */
export const IMPOSTOR_SHADER_KEY_3D = 'impostor';
const impostorShader = (): ShaderExtension3D =>
  defineShaderExtension3D({
    key: IMPOSTOR_SHADER_KEY_3D,
    order: -50,
    wgsl: {
      declare: IMPOSTOR,
      varyings:
        '    @location(11) impostorAt: vec3f,\n    @location(12) @interpolate(flat) impostorEye: vec4f,\n    @location(13) @interpolate(flat) impostorCell: vec4f,',
      // The quad turned to the viewer, moved since the last frame as far as the node has moved the instance.
      vertexWorld: /* wgsl */ `
    let impostorMoved = previousWorld.xyz - world.xyz;
    world = vec4f(egretImpostorCorner(model, position.xy), 1.0);
    if (writesVelocity) { previousWorld = vec4f(world.xyz + impostorMoved, 1.0); }
`,
      vertexOutput: /* wgsl */ `
    output.impostorAt = impostorAt;
    output.impostorEye = impostorEye;
    output.impostorCell = impostorCell;
    // Below 0 under a mirrored node, where the third axis points the other way.
    output.tangent = vec4f(model[0].xyz, determinant(mat3x3f(model[0].xyz, model[1].xyz, model[2].xyz)));
    output.normal = model[1].xyz;
`,
      base: READ + '    base = vec4f(base.rgb * impostorColor.rgb, base.a);\n',
      depth: READ + '    if (impostorColor.a < extensionParams[1].z) { discard; }\n',
      normal: /* wgsl */ `
    let impostorX = normalize(input.tangent.xyz);
    let impostorY = normalize(input.normal);
    let impostorZ = cross(impostorX, impostorY) * sign(input.tangent.w);
    n = normalize(impostorX * impostorNormal.x + impostorY * impostorNormal.y + impostorZ * impostorNormal.z);
`,
      // The quad stands in the middle of the model, where the model's own shadow is. A light that seems hidden is asked
      // for again where the surface in the picture lies.
      shade: /* wgsl */ `
    var visible = lightVisible;
    if (visible < 1.0) {
        for (var i = 0; i < i32(frame.lightCounts.x); i++) {
            if (frame.directionalDirection[i].w >= 0.0 && all(l == -frame.directionalDirection[i].xyz)) {
                let slot = i32(frame.directionalDirection[i].w);
                if (f32(i) == frame.cascadeInfo.x) { visible = cascadedShadowFactor(slot, impostorPlace, s.normal); }
                else { visible = shadowFactor(slot, impostorPlace, s.normal); }
                break;
            }
        }
    }
    return shadeDefault(s, l, radiance) * visible;
`,
      surface: '    impostorPlace = input.worldPosition + s.view * impostorHeight * input.impostorEye.w;\n'
    },
    textures: [
      { name: 'impostorColors', kind: '2d' },
      { name: 'impostorNormals', kind: '2d' }
    ],
    uniforms: 8
  });
/** An impostor on the quad of `Impostor3D.geometry`, placed by one of the pieces above. */
export const IMPOSTOR_SHADER_3D: ShaderExtension3D = /* @__PURE__ */ impostorShader();
