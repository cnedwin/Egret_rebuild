// SPDX-License-Identifier: Apache-2.0
// Tangents say which way the green of a normal map points. Some draws and files do without them and follow the
// texture coordinates instead: a crowd in one call, a flat-shaded mesh in a .glb. This finds what they would have said,
// and joins parts with and without tangents into one geometry.
import { Attribute3D, Geometry3D } from './Geometry3D.js';
import type { Texture3D } from './Texture3D.js';

interface Side {
  readonly layout: number;
  readonly tangent: number;
  readonly uv: number;
  /** Set where no triangle gave an answer: positions that move may. */
  readonly position: number | undefined;
  readonly against: boolean;
}
/** The most triangles asked; more would not change the answer of a model that has one. */
const ASKED = 2000;
const sides = new WeakMap<Geometry3D, Side>();

/** Below 0 when most triangles have a bitangent that points against growing `v`, above when along it. */
function vote(geometry: Geometry3D): number {
  const p = geometry.getAttribute('position')!.data,
    n = geometry.getAttribute('normal')?.data,
    t = geometry.getAttribute('tangent')!.data,
    uv = geometry.getAttribute('uv')!.data,
    index = geometry.index?.data,
    corners = index ? index.length : geometry.vertexCount,
    step = 3 * Math.max(1, Math.ceil(corners / (3 * ASKED)));
  let votes = 0;
  for (let at = 0; at + 2 < corners; at += step) {
    const i = index ? index[at]! : at,
      j = index ? index[at + 1]! : at + 1,
      k = index ? index[at + 2]! : at + 2,
      u1 = uv[2 * j]! - uv[2 * i]!,
      v1 = uv[2 * j + 1]! - uv[2 * i + 1]!,
      u2 = uv[2 * k]! - uv[2 * i]!,
      v2 = uv[2 * k + 1]! - uv[2 * i + 1]!,
      area = Math.sign(u1 * v2 - u2 * v1);
    if (!area) continue;
    const ax = p[3 * j]! - p[3 * i]!,
      ay = p[3 * j + 1]! - p[3 * i + 1]!,
      az = p[3 * j + 2]! - p[3 * i + 2]!,
      bx = p[3 * k]! - p[3 * i]!,
      by = p[3 * k + 1]! - p[3 * i + 1]!,
      bz = p[3 * k + 2]! - p[3 * i + 2]!,
      nx = n ? n[3 * i]! : ay * bz - az * by,
      ny = n ? n[3 * i + 1]! : az * bx - ax * bz,
      nz = n ? n[3 * i + 2]! : ax * by - ay * bx,
      tx = t[4 * i]!,
      ty = t[4 * i + 1]!,
      tz = t[4 * i + 2]!;
    // The bitangent of the first corner beside the way that v grows across the triangle.
    const along =
      (ny * tz - nz * ty) * (bx * u1 - ax * u2) +
      (nz * tx - nx * tz) * (by * u1 - ay * u2) +
      (nx * ty - ny * tx) * (bz * u1 - az * u2);
    votes += Math.sign(along) * area * (t[4 * i + 3]! < 0 ? -1 : 1) || 0;
  }
  return votes;
}

/**
 * Whether a draw without the tangents of `geometry` has to turn the green of its normal map to show the relief on the
 * side they give it. The tangents of a glTF file point it against growing `v`. `map` is the base map, whose transform
 * moves the coordinates: a negative repeat along `v` turns the way they grow. False without tangents.
 */
export function tangentsTurnGreen3D(geometry: Geometry3D, map: Texture3D | undefined): boolean {
  const position = geometry.getAttribute('position'),
    tangent = geometry.getAttribute('tangent'),
    uv = geometry.getAttribute('uv');
  if (tangent?.itemSize !== 4 || position?.itemSize !== 3 || uv?.itemSize !== 2) return false;
  const count = position.count,
    normal = geometry.getAttribute('normal');
  if (tangent.count !== count || uv.count !== count || (normal && normal.count !== count)) return false;
  let side = sides.get(geometry);
  if (
    side?.layout !== geometry.layoutVersion ||
    side.tangent !== tangent.version ||
    side.uv !== uv.version ||
    (side.position !== undefined && side.position !== position.version)
  ) {
    const votes = vote(geometry);
    side = {
      layout: geometry.layoutVersion,
      tangent: tangent.version,
      uv: uv.version,
      position: votes ? undefined : position.version,
      against: votes < 0
    };
    sides.set(geometry, side);
  }
  return side.against !== (map?.hasTransform === true && Math.cos(map.rotation) * map.repeat[1]! < 0);
}

/** The vertices of a part of a joined geometry, as the batch and the builder hold them. */
export interface TangentPart3D {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array | undefined;
  tangents: Float32Array | undefined;
  indices: Uint32Array;
}
/** The tangents of a geometry as four numbers for each vertex, or undefined when it has none that a draw could use. */
export function readTangents3D(geometry: Geometry3D): Float32Array | undefined {
  const tangent = geometry.getAttribute('tangent');
  return tangent?.itemSize === 4 && tangent.count === geometry.vertexCount
    ? Float32Array.from(tangent.data as ArrayLike<number>)
    : undefined;
}
/**
 * Gives a part tangents that follow its texture coordinates, as it is drawn without them: beside a part that has its
 * own it needs them too. A vertex that mirrored coordinates use both ways becomes two; `colors` holds one color for
 * each vertex and is given back for as many.
 */
export function followTangents3D(part: TangentPart3D, colors?: Float32Array): Float32Array | undefined {
  const geometry = new Geometry3D();
  geometry.setAttribute('position', new Attribute3D(part.positions, 3));
  geometry.setAttribute('normal', new Attribute3D(part.normals, 3));
  geometry.setAttribute('uv', new Attribute3D(part.uvs ?? new Float32Array((part.positions.length / 3) * 2), 2));
  if (colors) geometry.setAttribute('color', new Attribute3D(colors, 3));
  geometry.setIndex(part.indices);
  geometry.computeTangents();
  const data = (name: string): Float32Array => geometry.getAttribute(name)!.data as Float32Array;
  part.positions = data('position');
  part.normals = data('normal');
  if (part.uvs) part.uvs = data('uv');
  part.tangents = data('tangent');
  part.indices = Uint32Array.from(geometry.index!.data);
  geometry.dispose();
  return colors && data('color');
}
/** Writes `tangents` moved by a matrix, from vertex `at` of `out`. One that mirrors turns their handedness. */
export function placeTangents3D(
  out: Float32Array,
  at: number,
  tangents: ArrayLike<number>,
  m: ArrayLike<number>,
  mirrored: boolean
): void {
  for (let i = 0; i < tangents.length; i += 4) {
    const x = tangents[i]!,
      y = tangents[i + 1]!,
      z = tangents[i + 2]!,
      tx = m[0]! * x + m[4]! * y + m[8]! * z,
      ty = m[1]! * x + m[5]! * y + m[9]! * z,
      tz = m[2]! * x + m[6]! * y + m[10]! * z,
      length = Math.hypot(tx, ty, tz) || 1,
      o = at * 4 + i;
    out[o] = tx / length;
    out[o + 1] = ty / length;
    out[o + 2] = tz / length;
    out[o + 3] = tangents[i + 3]! < 0 !== mirrored ? -1 : 1;
  }
}
