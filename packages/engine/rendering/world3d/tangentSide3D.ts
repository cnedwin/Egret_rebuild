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

/** Triangles of a range that a file writes alike. */
export interface TangentPiece3D {
  /** The corners from the start of the range, or all of them. */
  readonly corners: readonly number[] | undefined;
  /** Tells these corners from others of the same range. */
  readonly key: string;
  /** Whether a file has the tangents of these triangles. */
  readonly tangents: boolean;
  /** How a file without them turns the normal map; undefined where the picture as it is will do. */
  readonly turn: TangentTurn3D | undefined;
}
/**
 * What the triangle at a corner shows of a normal map when its faces are flat: relief that its tangents point along
 * growing `v` (1) or against it (-1), relief as without tangents (0), or nothing that tells (undefined).
 */
function flatSide({ position, tangent, uv, index }: Framed, at: number): number | undefined {
  const p = position.data,
    t = tangent.data,
    c = uv.data,
    i = index ? index[at]! : at,
    j = index ? index[at + 1]! : at + 1,
    k = index ? index[at + 2]! : at + 2,
    v1 = c[2 * j + 1]! - c[2 * i + 1]!,
    v2 = c[2 * k + 1]! - c[2 * i + 1]!;
  if (!(v1 || v2 || c[2 * j]! - c[2 * i]! || c[2 * k]! - c[2 * i]!)) return undefined;
  const sum = (n: number): number => t[4 * i + n]! + t[4 * j + n]! + t[4 * k + n]!,
    tx = sum(0),
    ty = sum(1),
    tz = sum(2);
  if (tx === 0 && ty === 0 && tz === 0) return 0;
  const ax = p[3 * j]! - p[3 * i]!,
    ay = p[3 * j + 1]! - p[3 * i + 1]!,
    az = p[3 * j + 2]! - p[3 * i + 2]!,
    bx = p[3 * k]! - p[3 * i]!,
    by = p[3 * k + 1]! - p[3 * i + 1]!,
    bz = p[3 * k + 2]! - p[3 * i + 2]!,
    nx = ay * bz - az * by,
    ny = az * bx - ax * bz,
    nz = ax * by - ay * bx;
  // The bitangent in the middle of the face beside the gradient of v.
  const beside =
    (ny * tz - nz * ty) * (v1 * (by * nz - bz * ny) + v2 * (ny * az - nz * ay)) +
    (nz * tx - nx * tz) * (v1 * (bz * nx - bx * nz) + v2 * (nz * ax - nx * az)) +
    (nx * ty - ny * tx) * (v1 * (bx * ny - by * nx) + v2 * (nx * ay - ny * ax));
  return Math.sign(beside) * (sum(3) < 0 ? -1 : 1) || undefined;
}
/**
 * The corners `start` to `start + count` of a geometry, parted by what a file has to say about each triangle. Where it
 * has the tangents (`kept`), triangles whose tangents have no length do without. Where it has not, those that need the
 * green of the normal map turned stand apart from the others. `map` is the base map.
 */
export function tangentPieces3D(
  geometry: Geometry3D,
  start: number,
  count: number,
  kept: boolean,
  map: Texture3D | undefined
): readonly TangentPiece3D[] {
  const data = framed(geometry);
  if (data === undefined) return [{ corners: undefined, key: '', tangents: kept, turn: kept ? undefined : NO_TURN3D }];
  const { tangent, uv, index } = data,
    t = tangent.data,
    c = uv.data,
    vertex = (at: number): number => (index ? index[at]! : at),
    first: number[] = [],
    second: number[] = [],
    neither: number[] = [],
    turns = [turnOf3D(true, map), NO_TURN3D, turnOf3D(false, map)] as const;
  let bumps = false,
    red = false;
  for (let at = 0; at + 2 < count; at += 3) {
    const here = start + at,
      corners = [vertex(here), vertex(here + 1), vertex(here + 2)] as const,
      without = kept && corners.every(v => t[4 * v] === 0 && t[4 * v + 1] === 0 && t[4 * v + 2] === 0);
    let into = without ? second : first;
    if (without || !kept)
      bumps ||= corners.some(v => c[2 * v] !== c[2 * corners[0]] || c[2 * v + 1] !== c[2 * corners[0] + 1]);
    if (!kept) {
      const side = flatSide(data, here),
        turn = side === undefined ? undefined : turns[side + 1]!;
      into = turn === undefined ? neither : turn.green ? second : first;
      red ||= turn?.red === true;
    }
    into.push(at, at + 1, at + 2);
  }
  if (neither.length > 0) {
    const into = second.length > first.length ? second : first;
    for (const corner of neither) into.push(corner);
  }
  const mirrored = turns[0].green !== true,
    part = (corners: readonly number[], other: boolean): TangentPiece3D => ({
      corners: corners.length < count ? corners : undefined,
      key: [kept, mirrored, other].join(':'),
      tangents: kept && !other,
      // Triangles without a mapping show no relief, and take the picture that the others need.
      turn: !bumps || (kept && !other) ? undefined : kept ? NO_TURN3D : TURNS[(red ? 1 : 0) | (other ? 2 : 0)]!
    });
  return [
    ...(first.length > 0 || second.length === 0 ? [part(first, false)] : []),
    ...(second.length > 0 ? [part(second, true)] : [])
  ];
}
/**
 * `tangents` with one for every vertex, as a file has to have: a vertex without takes that of another corner of a
 * triangle, as it is drawn, and lies across its normal where none has one.
 */
export function wholeTangents3D(
  tangents: Float32Array,
  normals: Float32Array,
  index: ArrayLike<number> | undefined
): Float32Array {
  const count = tangents.length / 4,
    long = (v: number): boolean => tangents[4 * v] !== 0 || tangents[4 * v + 1] !== 0 || tangents[4 * v + 2] !== 0,
    out = tangents.slice(),
    laid = new Uint8Array(count),
    corners = index ? index.length : count;
  const lay = (v: number, x: number, y: number, z: number, w: number): void => {
    const nx = normals[3 * v]!,
      ny = normals[3 * v + 1]!,
      nz = normals[3 * v + 2]!,
      along = (x * nx + y * ny + z * nz) / (nx * nx + ny * ny + nz * nz || 1),
      flat = [x - nx * along, y - ny * along, z - nz * along];
    if (!(Math.hypot(...flat) > 1e-6)) return;
    out.set([...flat, w], 4 * v);
    laid[v] = 1;
  };
  for (let at = 0; at + 2 < corners; at += 3)
    for (let a = 0; a < 3; a++) {
      const v = index ? index[at + a]! : at + a;
      for (let b = 1; b < 3 && !(laid[v] || long(v)); b++) {
        const from = index ? index[at + ((a + b) % 3)]! : at + ((a + b) % 3);
        if (long(from))
          lay(v, tangents[4 * from]!, tangents[4 * from + 1]!, tangents[4 * from + 2]!, tangents[4 * from + 3]!);
      }
    }
  for (let v = 0; v < count; v++) {
    if (laid[v] || long(v)) continue;
    const x = Math.abs(normals[3 * v]!);
    // Across the normal, from the axis that is farther from it.
    if (x < Math.hypot(normals[3 * v + 1]!, normals[3 * v + 2]!)) lay(v, 1, 0, 0, tangents[4 * v + 3]!);
    else lay(v, 0, 1, 0, tangents[4 * v + 3]!);
  }
  return out;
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
 * mapping gets a tangent of no length, and is drawn as without tangents, or as the corners beside it that have one.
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
  // The handedness is one for a triangle, or its relief would turn over between two corners.
  for (let at = 0; at + 2 < corners; at += 3) {
    const three = [0, 1, 2].map(corner => (index ? index[at + corner]! : at + corner)),
      from = three.find(v => mapped[v]);
    if (from !== undefined) for (const v of three) if (!mapped[v]) tangent[v * 4 + 3] = tangent[from * 4 + 3]!;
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
