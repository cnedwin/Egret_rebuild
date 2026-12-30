// SPDX-License-Identifier: Apache-2.0
// Masses of instances and impostors on WebGL2: the rows as vertex streams, and the lines that go into the material
// shaders so that they read them. The rows are the 32 bytes WebGPU reads from storage; without a first instance in a
// draw call, the streams are pointed at the first row of each run instead. The dither is interleaved gradient noise
// (J. Jimenez, 2014), as in massShader3D.ts, whose GLSL twin this is.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { MASS_ROW_BYTES_3D } from '../../rendering/world3d/massCull3D.js';
import { massSource3D } from '../../rendering/world3d/MassInstances3D.js';
import type { MassInstances3D } from '../../rendering/world3d/MassInstances3D.js';
import type { Texture3D } from '../../rendering/world3d/Texture3D.js';
import type { Material3D } from '../../rendering/world3d/Material3D.js';
import type { GpuResources3D, Program3D } from './gpuResources3D.js';
import { TEXTURE_UNITS_3D } from './shaders3D.js';
import type { ShaderSources3D } from './shaders3D.js';

/** The four streams take the places of the matrix of an ordinary instance. */
const FIRST = 8;

const VERTEX = /* glsl */ `
#define aInstanceMatrix egretMassMatrix()
// Kept as square roots, so that dark tints keep their steps.
#define aInstanceColor vec4(aMassTint.rgb * aMassTint.rgb, 1.0)
vec3 egretMassTurn(vec4 q, vec3 v) {
    vec3 t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}
mat4 egretMassMatrix() {
    vec4 q = normalize(aMassTurn);
    return mat4(vec4(egretMassTurn(q, vec3(aMassPlace.w, 0.0, 0.0)), 0.0), vec4(egretMassTurn(q, vec3(0.0, aMassPlace.w, 0.0)), 0.0),
        vec4(egretMassTurn(q, vec3(0.0, 0.0, aMassPlace.w)), 0.0), vec4(aMassPlace.xyz, 1.0));
}
`;
const STREAMS = /* glsl */ `layout(location = 8) in vec4 aMassPlace;  // where it stands, and its size
layout(location = 9) in vec4 aMassTurn;
layout(location = 10) in vec4 aMassTint;
layout(location = 11) in vec2 aMassLast;   // how far it has faded, and a number of its own`;
const FADE = /* glsl */ `
flat in float vMassFade;
bool egretMassHidden() {
    float share = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    return vMassFade > 0.0 ? share < vMassFade : share >= -vMassFade;
}
`;

const IMPOSTOR_VERTEX = /* glsl */ `
uniform vec4 uImpostor[2];       // xyz: centre, w: radius; x: grid, y: one texel as a share of a picture, z: cut
out vec3 vImpostorAt;
out vec4 vImpostorAcross;         // the first axis, and below 0 where a mirrored node turns the third one round
flat out vec4 vImpostorEye;
flat out vec4 vImpostorCell;
vec3 egretImpostorViewer(vec3 center, float radius) {
    vec3 back = vec3(uView[0].z, uView[1].z, uView[2].z);
    vec3 sides = vec3(uViewProjection[0].w, uViewProjection[1].w, uViewProjection[2].w);
    if (dot(sides, sides) == 0.0) return center + back * radius * 1000.0;
    vec3 away = uView[3].xyz;
    return -vec3(dot(uView[0].xyz, away), dot(uView[1].xyz, away), dot(uView[2].xyz, away));
}
vec3 egretImpostorCorner(mat4 place, vec2 corner) {
    float size = max(length(place[1].xyz), 1.0e-9);
    vec3 center = (place * vec4(uImpostor[0].xyz, 1.0)).xyz;
    float radius = uImpostor[0].w * size;
    vec3 viewer = egretImpostorViewer(center, radius);
    float away = max(length(viewer - center), radius * 1.05);
    vec3 toward = normalize(viewer - center), right = vec3(toward.z, 0.0, -toward.x);
    if (dot(right, right) < 1.0e-8) right = vec3(1.0, 0.0, 0.0);
    right = normalize(right);
    vec3 up = cross(toward, right);
    float ratio = radius / away;
    vec3 offset = (right * corner.x + up * corner.y) / sqrt(1.0 - ratio * ratio);
    mat3 turn = transpose(mat3(place) * (1.0 / size));
    vImpostorAt = turn * offset;
    vImpostorEye = vec4(turn * (toward * away / radius), radius);
    vec3 view = turn * toward;
    view.y = max(view.y, 0.0);
    view /= max(abs(view.x) + view.y + abs(view.z), 1.0e-6);
    float last = uImpostor[1].x - 1.0;
    vec2 at = clamp(vec2(view.x + view.z, view.x - view.z) * 0.5 + 0.5, 0.0, 1.0) * last, cell = min(floor(at), vec2(last - 1.0));
    vImpostorCell = vec4(cell, at - cell);
    return center + offset * radius;
}
`;
const IMPOSTOR_FRAGMENT = /* glsl */ `
uniform vec4 uImpostor[2];
uniform highp sampler2D customTexture0;
uniform highp sampler2D customTexture1;
in vec3 vImpostorAt;
in vec4 vImpostorAcross;
flat in vec4 vImpostorEye;
flat in vec4 vImpostorCell;
vec4 impostorColor;
vec3 impostorNormal;
vec3 impostorPlace;
vec4 egretImpostorPicture(vec2 cell, vec2 dx, vec2 dy, out vec3 normal, out float height) {
    float grid = uImpostor[1].x, edge = 0.5 - uImpostor[1].y;
    vec2 p = cell / (grid - 1.0) * 2.0 - 1.0, flatly = vec2(p.x + p.y, p.x - p.y) * 0.5;
    vec3 d = normalize(vec3(flatly.x, max(0.0, 1.0 - abs(flatly.x) - abs(flatly.y)), flatly.y)), r = vec3(1.0, 0.0, 0.0);
    float level = length(d.xz);
    if (level > 1.0e-4) r = vec3(d.z, 0.0, -d.x) / level;
    vec3 u = cross(d, r), eye = vImpostorEye.xyz, ray = vImpostorAt - eye;
    float fall = min(dot(ray, d), -1.0e-3), start = dot(eye, d);
    vec3 hit = eye + ray * (-start / fall);
    vec2 uv = vec2(dot(hit, r), -dot(hit, u)) * 0.5, tile = cell + 0.5;
    vec4 first = textureGrad(customTexture1, (tile + clamp(uv, -edge, edge)) / grid, dx, dy);
    hit = eye + ray * ((first.a * 2.0 - 1.0 - start) / fall);
    uv = vec2(dot(hit, r), -dot(hit, u)) * 0.5;
    vec2 place = (tile + clamp(uv, -edge, edge)) / grid;
    normal = textureGrad(customTexture1, place, dx, dy).xyz * 2.0 - 1.0;
    height = dot(hit, eye) / max(length(eye), 1.0e-6);
    return textureGrad(customTexture0, place, dx, dy);
}
void egretImpostorRead() {
    float scale = 0.5 / uImpostor[1].x;
    vec2 gx = vec2(length(dFdx(vImpostorAt)) * scale, 0.0), gy = vec2(0.0, length(dFdy(vImpostorAt)) * scale);
    vec2 cell = vImpostorCell.xy, f = vImpostorCell.zw, side = f.x > f.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec3 an, bn, cn;
    float ah, bh, ch;
    vec4 a = egretImpostorPicture(cell, gx, gy, an, ah), b = egretImpostorPicture(cell + side, gx, gy, bn, bh),
        c = egretImpostorPicture(cell + 1.0, gx, gy, cn, ch);
    vec3 shares = vec3(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y)) * vec3(a.a, b.a, c.a);
    float total = shares.x + shares.y + shares.z;
    vec3 part = shares / max(total, 1.0e-5);
    impostorColor = vec4(a.rgb * part.x + b.rgb * part.y + c.rgb * part.z, total);
    vec3 own = an * part.x + bn * part.y + cn * part.z, x = normalize(vImpostorAcross.xyz), y = normalize(vNormal);
    impostorNormal = normalize(x * own.x + y * own.y + cross(x, y) * sign(vImpostorAcross.w) * own.z);
    // Shadows, lights and fog are taken where the surface in the picture lies, not on the quad in its middle.
    impostorPlace = vWorldPosition + normalize(uCameraPosition.xyz - vWorldPosition) * (ah * part.x + bh * part.y + ch * part.z) * vImpostorEye.w;
}
#define vWorldPosition impostorPlace
`;

function put(text: string, anchor: string, more: string, instead = false): string {
  const at = text.indexOf(anchor);
  if (at < 0 || text.indexOf(anchor, at + 1) >= 0)
    throw new World3DError('WORLD3D_SHADER_FAILED', 'instances of a mass: ' + anchor);
  return text.slice(0, instead ? at : at + anchor.length) + more + text.slice(at + anchor.length);
}
/** A pair of material shaders with instancing, made to read the rows of a mass and, for an impostor, its pictures. */
export function massSources3D(sources: ShaderSources3D, fading: boolean, impostor: boolean): ShaderSources3D {
  let { vertex, fragment } = sources;
  vertex = put(vertex, 'layout(location = 8) in mat4 aInstanceMatrix;', STREAMS, true);
  vertex = put(vertex, '\nout vec4 vColor;\n', (fading ? 'flat out float vMassFade;\n' : '') + VERTEX);
  if (fading) {
    vertex = put(vertex, '\n    vUv1 = aUv1;\n', '    vMassFade = aMassLast.x;\n');
    fragment = put(fragment, '\nvoid main() {\n', '    if (egretMassHidden()) discard;\n');
  }
  if (impostor) {
    vertex = put(vertex, '\nout vec4 vColor;\n', IMPOSTOR_VERTEX);
    vertex = put(
      vertex,
      '\n    vec4 world = model * vec4(position, 1.0);\n',
      '    world = vec4(egretImpostorCorner(model, position.xy), 1.0);\n'
    );
    vertex = put(
      vertex,
      '\n    vUv1 = aUv1;\n',
      '    vNormal = model[1].xyz;\n    vImpostorAcross = vec4(model[0].xyz, determinant(mat3(model)));\n'
    );
    // The slopes of the picture's place are asked for before any pixel is given up.
    fragment = put(
      fragment,
      '\nvoid main() {\n',
      '    egretImpostorRead();\n    if (impostorColor.a < uImpostor[1].z) discard;\n'
    );
    fragment = put(fragment, '\n    vec4 base = uColor * vColor;\n', '    base.rgb *= impostorColor.rgb;\n');
    if (!vertex.includes('#define DEPTH_ONLY\n'))
      fragment = put(fragment, '\n    s.normal = surfaceNormal();\n', '    s.normal = impostorNormal;\n');
  }
  // The pictures go below the fade, whose text they do not use, and above everything that reads a place in the world.
  return {
    vertex,
    fragment: put(fragment, '\nin vec4 vColor;\n', (fading ? FADE : '') + (impostor ? IMPOSTOR_FRAGMENT : ''))
  };
}

/** The pictures and the measures of an impostor. */
export function applyImpostorWebGL23D(
  gl: WebGL2RenderingContext,
  { uniforms }: Program3D,
  resources: GpuResources3D,
  material: Material3D
): void {
  const { uniforms: values, textures } = material.extension!;
  if (uniforms['uImpostor']) gl.uniform4fv(uniforms['uImpostor'], values);
  resources.bindTexture(TEXTURE_UNITS_3D.customTexture, textures['impostorColors'] as Texture3D);
  resources.bindTexture(TEXTURE_UNITS_3D.customTexture + 1, textures['impostorNormals'] as Texture3D);
}

interface MassBuffers {
  readonly rows: WebGLBuffer;
  rowsVersion: number;
  picked: WebGLBuffer | undefined;
  pickedVersion: number;
  lastFrame: number;
}
const edited = new Uint32Array(64);

/** The rows of masses of instances in vertex buffers. */
export class MassRowsWebGL23D {
  readonly #entries = new Map<MassInstances3D, MassBuffers>();
  readonly #gl: WebGL2RenderingContext;
  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
  }
  #buffer(): WebGLBuffer {
    const buffer = this.#gl.createBuffer();
    if (!buffer) throw new World3DError('WORLD3D_CONTEXT_LOST', 'createBuffer');
    return buffer;
  }
  /** Bind the buffer that holds the rows of a run, brought up to date. */
  bind(mesh: MassInstances3D, frame: number, picked: boolean): void {
    const gl = this.#gl;
    let entry = this.#entries.get(mesh);
    if (!entry)
      this.#entries.set(
        mesh,
        (entry = { rows: this.#buffer(), rowsVersion: -1, picked: undefined, pickedVersion: -1, lastFrame: frame })
      );
    entry.lastFrame = frame;
    const source = massSource3D(mesh);
    if (picked) {
      const { rows, used, version } = source.picked;
      gl.bindBuffer(gl.ARRAY_BUFFER, (entry.picked ??= this.#buffer()));
      if (entry.pickedVersion === version) return;
      // A new store each time: what an earlier view of the frame draws from stays as it is.
      gl.bufferData(gl.ARRAY_BUFFER, rows, gl.STREAM_DRAW, 0, (used * MASS_ROW_BYTES_3D) / 4);
      entry.pickedVersion = version;
      return;
    }
    const { rows, rowsVersion } = source;
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.rows);
    if (entry.rowsVersion === rowsVersion) return;
    const changes = entry.rowsVersion < 0 ? -1 : source.edits(entry.rowsVersion, edited);
    if (changes < 0) gl.bufferData(gl.ARRAY_BUFFER, rows, gl.STATIC_DRAW);
    for (let i = 0; i < changes; i++) {
      const row = edited[i]!;
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        row * MASS_ROW_BYTES_3D,
        rows,
        (row * MASS_ROW_BYTES_3D) / 4,
        MASS_ROW_BYTES_3D / 4
      );
    }
    entry.rowsVersion = rowsVersion;
  }
  /** Point the streams of the bound vertex array at a row of the bound buffer. */
  point(first: number): void {
    const gl = this.#gl,
      at = first * MASS_ROW_BYTES_3D;
    gl.vertexAttribPointer(FIRST, 4, gl.FLOAT, false, MASS_ROW_BYTES_3D, at);
    gl.vertexAttribPointer(FIRST + 1, 4, gl.SHORT, true, MASS_ROW_BYTES_3D, at + 16);
    gl.vertexAttribPointer(FIRST + 2, 4, gl.UNSIGNED_BYTE, true, MASS_ROW_BYTES_3D, at + 24);
    gl.vertexAttribPointer(FIRST + 3, 2, gl.SHORT, true, MASS_ROW_BYTES_3D, at + 28);
  }
  /** Release what no frame has drawn from since `frame`. */
  retire(frame: number): void {
    for (const [mesh, entry] of this.#entries) {
      if (entry.lastFrame >= frame) continue;
      this.#gl.deleteBuffer(entry.rows);
      if (entry.picked) this.#gl.deleteBuffer(entry.picked);
      this.#entries.delete(mesh);
    }
  }
  /** The context is gone, and its buffers with it. */
  forgetContext(): void {
    this.#entries.clear();
  }
}
/** Switch on the four streams in the bound vertex array. */
export function enableMassStreams3D(gl: WebGL2RenderingContext): void {
  for (let location = FIRST; location < FIRST + 4; location++) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribDivisor(location, 1);
  }
}
