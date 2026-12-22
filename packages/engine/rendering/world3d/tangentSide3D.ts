// SPDX-License-Identifier: Apache-2.0
// Tangents say which way the green of a normal map points. Some draws and files do without them and follow the
// texture coordinates instead: a crowd in one call, a flat-shaded mesh in a .glb. This finds what they would have said,
// and joins parts with and without tangents into one geometry.
import { Attribute3D, Geometry3D } from './Geometry3D.js';
import type { Texture3D } from './Texture3D.js';

/** What a draw without the tangents of its geometry has to change to show the relief of a normal map as they do. */
export interface TangentTurn3D {
  readonly red: boolean;
  readonly green: boolean;
}
const TURNS: readonly TangentTurn3D[] = Array.from({ length: 4 }, (_, bits) =>
  Object.freeze({ red: (bits & 1) > 0, green: (bits & 2) > 0 })
);
/** The turn of a draw with tangents, or of a geometry without. */
export const NO_TURN3D: TangentTurn3D = TURNS[0]!;
/**
 * The turn where the tangents point the green `against` growing `v` or along it. `map` is the base map: a negative
 * repeat moves the coordinates the other way, and tangents do not go with it.
 */
export function turnOf3D(against: boolean, map: Texture3D | undefined): TangentTurn3D {
  const way = map?.hasTransform === true ? Math.cos(map.rotation) : 1,
    mirrored = (axis: number): boolean => map !== undefined && way * map.repeat[axis]! < 0;
  return TURNS[(mirrored(0) ? 1 : 0) | (against !== mirrored(1) ? 2 : 0)]!;
}

/** The vertex data that says which way tangents point. */
interface Framed {
  readonly position: Attribute3D;
  readonly normal: Attribute3D | undefined;
  readonly tangent: Attribute3D;
  readonly uv: Attribute3D;
  readonly index: ArrayLike<number> | undefined;
}
function framed(geometry: Geometry3D): Framed | undefined {
  const position = geometry.getAttribute('position'),
    normal = geometry.getAttribute('normal'),
    tangent = geometry.getAttribute('tangent'),
    uv = geometry.getAttribute('uv');
  if (tangent?.itemSize !== 4 || position?.itemSize !== 3 || uv?.itemSize !== 2) return undefined;
  const { count } = position;
  if (tangent.count !== count || uv.count !== count || (normal && normal.count !== count)) return undefined;
  return { position, normal, tangent, uv, index: geometry.index?.data };
}
/** Whether the bitangent of the triangle at a corner points along growing `v` (1) or against it (-1); 0 for neither. */
function sideAt({ position, normal, tangent, uv, index }: Framed, at: number): number {
  const p = position.data,
    n = normal?.data,
    t = tangent.data,
    c = uv.data,
    i = index ? index[at]! : at,
    j = index ? index[at + 1]! : at + 1,
    k = index ? index[at + 2]! : at + 2,
    u1 = c[2 * j]! - c[2 * i]!,
    v1 = c[2 * j + 1]! - c[2 * i + 1]!,
    u2 = c[2 * k]! - c[2 * i]!,
    v2 = c[2 * k + 1]! - c[2 * i + 1]!,
    area = Math.sign(u1 * v2 - u2 * v1);
  if (!area) return 0;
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
  const beside =
    (ny * tz - nz * ty) * (bx * u1 - ax * u2) +
    (nz * tx - nx * tz) * (by * u1 - ay * u2) +
    (nx * ty - ny * tx) * (bz * u1 - az * u2);
  return Math.sign(beside) * area * (t[4 * i + 3]! < 0 ? -1 : 1) || 0;
}

interface Side {
  readonly layout: number;
  readonly tangent: number;
  readonly uv: number;
  readonly normal: number | undefined;
  readonly index: number | undefined;
  /** Set where no triangle gave an answer: positions that move may. */
  readonly position: number | undefined;
  readonly against: boolean;
}
/** The most triangles a draw asks; more would not change the answer of a model that has one. */
const ASKED = 2000;
const sides = new WeakMap<Geometry3D, Side>();

/**
 * How a draw without the tangents of `geometry` has to turn a normal map to show the relief on the side they give it,
 * which most triangles decide. The tangents of a glTF file point the green against growing `v`. No turn without
 * tangents.
 */
export function tangentsTurn3D(geometry: Geometry3D, map: Texture3D | undefined): TangentTurn3D {
  const data = framed(geometry);
  if (data === undefined) return NO_TURN3D;
  const { position, normal, tangent, uv } = data;
  let side = sides.get(geometry);
  if (
    side?.layout !== geometry.layoutVersion ||
    side.tangent !== tangent.version ||
    side.uv !== uv.version ||
    side.normal !== normal?.version ||
    side.index !== geometry.index?.version ||
    (side.position !== undefined && side.position !== position.version)
  ) {
    const corners = geometry.index?.count ?? geometry.vertexCount,
      step = 3 * Math.max(1, Math.ceil(corners / (3 * ASKED)));
    let votes = 0;
    for (let at = 0; at + 2 < corners; at += step) votes += sideAt(data, at);
    side = {
      layout: geometry.layoutVersion,
      tangent: tangent.version,
      uv: uv.version,
      normal: normal?.version,
      index: geometry.index?.version,
      position: votes ? undefined : position.version,
      against: votes < 0
    };
    sides.set(geometry, side);
  }
  return turnOf3D(side.against, map);
}

/** Triangles of a range that a file writes alike: `corners` from its start, or all of them. */
export interface TangentPiece3D {
  readonly corners: readonly number[] | undefined;
  /** Drawn by their tangents, and with a file that has them. */
  readonly tangents: boolean;
  /** Without them, whether they pointed the green against growing `v`. */
  readonly against: boolean;
}
/**
 * The corners `start` to `start + count` of a geometry with tangents, parted by what a file has to say about each
 * triangle. Where it has the tangents (`kept`), triangles whose tangents have no length do without. Where it has not,
 * those that point the green against growing `v` stand apart from the others.
 */
export function tangentPieces3D(
  geometry: Geometry3D,
  start: number,
  count: number,
  kept: boolean
): readonly TangentPiece3D[] {
  const data = framed(geometry);
  if (data === undefined) return [{ corners: undefined, tangents: kept, against: false }];
  const t = data.tangent.data,
    corner = (at: number): number => 4 * (data.index ? data.index[at]! : at),
    long = (at: number): boolean => {
      const i = corner(at);
      return t[i] !== 0 || t[i + 1] !== 0 || t[i + 2] !== 0;
    },
    first: number[] = [],
    second: number[] = [],
    neither: number[] = [];
  for (let at = 0; at + 2 < count; at += 3) {
    const here = start + at,
      side = kept ? (long(here) || long(here + 1) || long(here + 2) ? 1 : -1) : sideAt(data, here);
    (side > 0 ? first : side < 0 ? second : neither).push(at, at + 1, at + 2);
  }
  // A triangle that says nothing has no relief to turn.
  if (neither.length) (second.length > first.length ? second : first).push(...neither);
  const piece = (corners: readonly number[], other: boolean): TangentPiece3D => ({
    corners: corners.length < count ? corners : undefined,
    tangents: kept && !other,
    against: !kept && other
  });
  return [
    ...(first.length || !second.length ? [piece(first, false)] : []),
    ...(second.length ? [piece(second, true)] : [])
  ];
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
 * Gives `geometry` tangents that follow its texture coordinates, as it is drawn without them: beside a part that has
 * its own it needs them too. A vertex that mirrored coordinates use both ways becomes two. One whose triangles have no
 * mapping gets a tangent of no length, and is drawn as without tangents.
 */
function follow(geometry: Geometry3D): void {
  geometry.computeTangents();
  const tangent = geometry.getAttribute('tangent')!.data,
    uv = geometry.getAttribute('uv')!.data,
    index = geometry.index?.data,
    corners = index ? index.length : geometry.vertexCount,
    mapped = new Uint8Array(geometry.vertexCount);
  for (let at = 0; at + 2 < corners; at += 3) {
    const i = index ? index[at]! : at,
      j = index ? index[at + 1]! : at + 1,
      k = index ? index[at + 2]! : at + 2;
    if (
      (uv[2 * j]! - uv[2 * i]!) * (uv[2 * k + 1]! - uv[2 * i + 1]!) !==
      (uv[2 * k]! - uv[2 * i]!) * (uv[2 * j + 1]! - uv[2 * i + 1]!)
    )
      mapped[i] = mapped[j] = mapped[k] = 1;
  }
  for (let v = 0; v < mapped.length; v++) if (!mapped[v]) tangent.fill(0, v * 4, v * 4 + 3);
}
/** Gives a part tangents that follow its coordinates. `colors` has one for each vertex and is given back for as many. */
export function followTangents3D(part: TangentPart3D, colors?: Float32Array): Float32Array | undefined {
  const geometry = new Geometry3D();
  geometry.setAttribute('position', new Attribute3D(part.positions, 3));
  geometry.setAttribute('normal', new Attribute3D(part.normals, 3));
  geometry.setAttribute('uv', new Attribute3D(part.uvs ?? new Float32Array((part.positions.length / 3) * 2), 2));
  if (colors) geometry.setAttribute('color', new Attribute3D(colors, 3));
  geometry.setIndex(part.indices);
  follow(geometry);
  const data = (name: string): Float32Array => geometry.getAttribute(name)!.data as Float32Array;
  part.positions = data('position');
  part.normals = data('normal');
  if (part.uvs) part.uvs = data('uv');
  part.tangents = data('tangent');
  part.indices = Uint32Array.from(geometry.index!.data);
  geometry.dispose();
  return colors && data('color');
}
/** `geometry`, or where it can have tangents and has none a copy with ones that follow its coordinates. */
export function withTangents3D(geometry: Geometry3D): Geometry3D {
  const { position, normal, uv, tangent } = Object.fromEntries(geometry.attributes);
  if (tangent || geometry.topology !== 'triangles') return geometry;
  if (position?.itemSize !== 3 || normal?.itemSize !== 3 || uv?.itemSize !== 2) return geometry;
  const copy = new Geometry3D();
  for (const [name, attribute] of geometry.attributes) copy.setAttribute(name, attribute);
  if (geometry.index) copy.setIndex(geometry.index.data as Uint16Array | Uint32Array);
  follow(copy);
  return copy;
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
