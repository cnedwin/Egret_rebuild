// SPDX-License-Identifier: Apache-2.0
// The shapes of a Graphics, as triangles. A node whose drawing is more than filled rectangles keeps one list of
// coloured triangles, in drawing order, and a path still being drawn. Capture reads them as one shared geometry.
import { createImageData2D, createSharedGeometry2D } from '@egret/contracts';
import type { ImageData2D, Matrix2D, Rectangle2D, SharedGeometry2D } from '@egret/contracts';
import { decodeSRGBByte } from '@egret/contracts';
import { circleSides, cutForGradient, fillNonZero, gradientColor, outlineCrosses } from './graphicsFill.js';
import type { FillPiece, ShapeGradient } from './graphicsFill.js';
import type { AssetLease } from './AssetLease.js';
import type { Texture } from './Texture.js';

/**
 * An image as a fill: the lease of its texture, whether it repeats, and the map from a node's units to the image, in
 * which 0 to 1 is once across it: `u = a·x + c·y + tx` and `v = b·x + d·y + ty`.
 */
export interface ShapeBitmap {
  readonly lease: AssetLease<Texture>;
  readonly repeat: boolean;
  readonly width: number;
  readonly height: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}
/** `feather` is how far, in the node's units, the edge of what is painted fades to nothing; none when it is not there. */
export interface ShapePaint {
  readonly color: number;
  readonly alpha: number;
  readonly gradient?: ShapeGradient | undefined;
  readonly bitmap?: ShapeBitmap | undefined;
  readonly feather?: number | undefined;
}
export type LineCaps = 'none' | 'round' | 'square';
export type LineJoints = 'miter' | 'round' | 'bevel';
/** A line: its width, how its ends and corners are drawn, and the lengths of its dashes and gaps in turn, if it is dashed. */
export interface ShapeLine extends ShapePaint {
  readonly width: number;
  readonly caps: LineCaps;
  readonly joints: LineJoints;
  readonly miterLimit: number;
  readonly dash: readonly number[] | undefined;
}
/** A path being drawn with moveTo and lineTo: its paints, and each subpath as x, y pairs. */
export interface ShapePath {
  readonly fill: ShapePaint | undefined;
  readonly line: ShapeLine | undefined;
  readonly subpaths: number[][];
}
/**
 * Triangles that are drawn together: x, y of each vertex; linear-light r, g, b and alpha of each vertex; where each
 * vertex is in its image; three vertex numbers for each triangle. They are over one white pixel, or over an image.
 */
export interface ShapeBatch {
  positions: number[];
  colors: number[];
  uvs: number[];
  indices: number[];
  bitmap: ShapeBitmap | undefined;
}
/** A drawing in order: the batches that are finished, and the one being added to. A fill of another image begins a batch. */
export interface ShapeDrawing extends ShapeBatch {
  done: ShapeBatch[];
}
export interface ShapeState extends ShapeDrawing {
  path: ShapePath | undefined;
  /** What the lists and the path give, made when capture or bounds first ask after a change. */
  resolved: ResolvedShape | undefined;
}
/** One geometry for each batch that has a triangle, in drawing order, with the image it is drawn over if it has one. */
export interface ResolvedPart {
  readonly geometry: SharedGeometry2D;
  readonly bitmap: ShapeBitmap | undefined;
}
export interface ResolvedShape {
  readonly parts: readonly ResolvedPart[];
  readonly bounds: Rectangle2D;
}

/** The most one node's shapes may hold: what one shared geometry takes. */
export const GRAPHICS_SHAPE_LIMITS = Object.freeze({
  maxVertices: 65536,
  maxIndices: 196608,
  maxLogicalBytes: 4980736,
  maxPathPoints: 8192,
  maxLineWidth: 1024,
  maxDashes: 16384,
  maxGradientStops: 16,
  maxFillTriangles: 16384,
  maxBatches: 16,
  maxRepeatPixels: 8192
});

/** The one white pixel every shape samples: its colour is the colour of its vertices. */
export const SHAPE_PAGE: ImageData2D = createImageData2D({
  width: 1,
  height: 1,
  pixels: new Uint8Array([255, 255, 255, 255])
});
export const SHAPE_REGION = Object.freeze({
  packed: Object.freeze({ x: 0, y: 0, width: 1, height: 1 }),
  logicalWidth: 1,
  logicalHeight: 1,
  trimX: 0,
  trimY: 0,
  quarterTurn: 0 as const
});

export function createShapeState(): ShapeState {
  return {
    positions: [],
    colors: [],
    uvs: [],
    indices: [],
    bitmap: undefined,
    done: [],
    path: undefined,
    resolved: undefined
  };
}
/** A copy that can be drawn on without changing the drawing it was made from. */
export function copyDrawing(from: ShapeDrawing): ShapeDrawing {
  return {
    positions: from.positions.slice(),
    colors: from.colors.slice(),
    uvs: from.uvs.slice(),
    indices: from.indices.slice(),
    bitmap: from.bitmap,
    done: from.done.slice()
  };
}
/** Makes the batch being added to one over this image, or over the white pixel: the one it is, if it is, and otherwise a new one after it. */
function batchFor(target: Target, bitmap: ShapeBitmap | undefined): void {
  const now = target.bitmap;
  if (
    now === bitmap ||
    (now !== undefined && bitmap !== undefined && now.lease === bitmap.lease && now.repeat === bitmap.repeat)
  )
    return;
  if (target.indices.length !== 0) {
    target.done.push({
      positions: target.positions,
      colors: target.colors,
      uvs: target.uvs,
      indices: target.indices,
      bitmap: now
    });
    target.positions = [];
    target.colors = [];
    target.uvs = [];
    target.indices = [];
  } else {
    target.positions.length = 0;
    target.colors.length = 0;
    target.uvs.length = 0;
  }
  target.bitmap = bitmap;
}

type Target = ShapeDrawing;
function paint(target: Target, points: readonly number[], color: ShapePaint): number {
  const first = target.positions.length / 2;
  const r = decodeSRGBByte(color.color >> 16),
    g = decodeSRGBByte(color.color >> 8),
    b = decodeSRGBByte(color.color);
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]!,
      y = points[i + 1]!,
      bitmap = color.bitmap;
    target.positions.push(x, y);
    // Over an image a vertex is white and says where in the image it is; over the white pixel it is the pixel's middle.
    if (bitmap !== undefined) {
      target.colors.push(1, 1, 1, 1);
      target.uvs.push(bitmap.a * x + bitmap.c * y + bitmap.tx, bitmap.b * x + bitmap.d * y + bitmap.ty);
      continue;
    }
    target.uvs.push(0.5, 0.5);
    if (color.gradient === undefined) target.colors.push(r, g, b, color.alpha);
    else gradientColor(color.gradient, points[i]!, points[i + 1]!, target.colors, target.colors.length);
  }
  return first;
}
/** Twice the signed area of a polygon given as x, y pairs. */
function area2(points: readonly number[]): number {
  let sum = 0;
  for (let i = 0, n = points.length; i < n; i += 2) {
    const j = (i + 2) % n;
    sum += points[i]! * points[j + 1]! - points[j]! * points[i + 1]!;
  }
  return sum;
}
/** Drops a point equal to the one before it, and a last point equal to the first. */
function distinct(points: readonly number[], closed: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]!,
      y = points[i + 1]!,
      n = out.length;
    if (n === 0 || out[n - 2] !== x || out[n - 1] !== y) out.push(x, y);
  }
  if (closed && out.length >= 4 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1]) out.length -= 2;
  return out;
}

/** A convex outline as a fan from its first corner. */
export function fillConvex(target: Target, outline: readonly number[], color: ShapePaint): void {
  const points = distinct(outline, true),
    count = points.length / 2;
  if (count < 3 || area2(points) === 0) return;
  const first = paint(target, points, color);
  for (let i = 1; i + 1 < count; i++) target.indices.push(first, first + i, first + i + 1);
}
/** Any simple outline, by cutting ears. An outline that crosses itself is filled without a promise about where. */
export function fillPolygon(target: Target, outline: readonly number[], color: ShapePaint): void {
  const points = distinct(outline, true),
    count = points.length / 2,
    area = area2(points);
  if (count < 3 || area === 0) return;
  const first = paint(target, points, color),
    sign = area > 0 ? 1 : -1;
  const ring: number[] = [];
  for (let i = 0; i < count; i++) ring.push(i);
  const cross = (a: number, b: number, c: number): number =>
    (points[2 * b]! - points[2 * a]!) * (points[2 * c + 1]! - points[2 * a + 1]!) -
    (points[2 * b + 1]! - points[2 * a + 1]!) * (points[2 * c]! - points[2 * a]!);
  const inside = (a: number, b: number, c: number, p: number): boolean =>
    sign * cross(a, b, p) >= 0 && sign * cross(b, c, p) >= 0 && sign * cross(c, a, p) >= 0;
  let guard = 2 * count * count;
  for (let at = 0; ring.length > 3 && guard-- > 0; ) {
    const n = ring.length,
      a = ring[(at + n - 1) % n]!,
      b = ring[at % n]!,
      c = ring[(at + 1) % n]!;
    let ear = sign * cross(a, b, c) > 0;
    for (let k = 0; ear && k < n; k++) {
      const p = ring[k]!;
      if (p !== a && p !== b && p !== c && inside(a, b, c, p)) ear = false;
    }
    if (ear) {
      target.indices.push(first + a, first + b, first + c);
      ring.splice(at % n, 1);
      at = at % ring.length;
    } else if (sign * cross(a, b, c) === 0) {
      ring.splice(at % n, 1);
      at = at % ring.length;
    } else at = (at + 1) % n;
  }
  // What no ear could be cut from is closed as a fan, so that a degenerate outline still ends.
  for (let i = 1; i + 1 < ring.length; i++)
    target.indices.push(first + ring[0]!, first + ring[i]!, first + ring[i + 1]!);
}
/**
 * Tells which vertices are at one place, as a text of both coordinates would. Writing one for every corner is what a line
 * that is drawn anew in each frame took longest for where scripts are not compiled.
 */
class Places {
  readonly #positions: readonly number[];
  /** The vertex of a place by one number that is hardly ever that of two places, and the vertices for which it was. */
  readonly #vertices = new Map<number, number>();
  readonly #others: number[] = [];
  constructor(positions: readonly number[]) {
    this.#positions = positions;
  }
  /** The first vertex that was asked for with this place, which is this one if there was none. */
  at(x: number, y: number, vertex: number): number {
    const P = this.#positions,
      key = x + 1.618033988749895 * y,
      first = this.#vertices.get(key);
    if (first === undefined) {
      this.#vertices.set(key, vertex);
      return vertex;
    }
    if (P[2 * first] === x && P[2 * first + 1] === y) return first;
    for (const other of this.#others) if (P[2 * other] === x && P[2 * other + 1] === y) return other;
    this.#others.push(vertex);
    return vertex;
  }
}
/** Triangles given as x, y of each corner, added with one vertex for each different corner. */
function addTriangles(target: Target, triangles: readonly number[], color: ShapePaint, boundary?: number[]): void {
  const known = new Places(target.positions),
    one = [0, 0],
    corner = [0, 0, 0];
  let kept = 0;
  for (let i = 0; i < triangles.length; i += 6) {
    for (let k = 0; k < 3; k++) {
      const x = triangles[i + 2 * k]!,
        y = triangles[i + 2 * k + 1]!,
        next = target.positions.length / 2,
        index = known.at(x, y, next);
      if (index === next) {
        one[0] = x;
        one[1] = y;
        paint(target, one, color);
      }
      corner[k] = index;
    }
    if (corner[0] !== corner[1] && corner[1] !== corner[2] && corner[2] !== corner[0]) {
      target.indices.push(corner[0]!, corner[1]!, corner[2]!);
      if (boundary !== undefined) boundary[kept++] = boundary[i / 6]!;
    }
  }
  if (boundary !== undefined) boundary.length = kept;
}
/** Three side bits per original triangle. Coincident vertices share the same edge identity. */
function originalBoundary(target: Target, firstIndex: number): number[] {
  const { positions, indices } = target,
    count = positions.length / 2;
  const masks = new Array<number>((indices.length - firstIndex) / 3).fill(0);
  const places = new Places(positions),
    sides = new Map<number, number>();
  const same = (vertex: number): number => places.at(positions[2 * vertex]!, positions[2 * vertex + 1]!, vertex);
  for (let at = firstIndex; at < indices.length; at += 3) {
    const corners = [same(indices[at]!), same(indices[at + 1]!), same(indices[at + 2]!)];
    if (corners[0] === corners[1] || corners[1] === corners[2] || corners[2] === corners[0]) continue;
    for (let side = 0; side < 3; side++) {
      const a = corners[side]!,
        b = corners[(side + 1) % 3]!,
        key = a < b ? a * count + b : b * count + a;
      sides.set(key, sides.has(key) ? -1 : at - firstIndex + side);
    }
  }
  for (const side of sides.values())
    if (side >= 0) {
      const triangle = Math.floor(side / 3);
      masks[triangle] = masks[triangle]! | (1 << (side % 3));
    }
  return masks;
}
/** The triangles added to a target since a mark, taken back out of it. Their sides are told apart only for an edge that fades. */
function takeTriangles(target: Target, vertices: number, indices: number, fades: boolean): FillPiece[] {
  const masks = fades ? originalBoundary(target, indices) : undefined,
    out: FillPiece[] = [];
  for (let i = indices; i < target.indices.length; i += 3) {
    const mask = masks?.[(i - indices) / 3] ?? 0,
      points: number[] = [];
    for (let k = 0; k < 3; k++) {
      const v = target.indices[i + k]!;
      points.push(target.positions[2 * v]!, target.positions[2 * v + 1]!);
    }
    out.push({ points, edges: [(mask & 1) !== 0, (mask & 2) !== 0, (mask & 4) !== 0] });
  }
  target.positions.length = 2 * vertices;
  target.colors.length = 4 * vertices;
  target.uvs.length = 2 * vertices;
  target.indices.length = indices;
  return out;
}
/**
 * What closed outlines cover, filled. One outline that does not cross itself is cut into ears; several, or one that
 * crosses itself, are filled by the non-zero rule, so an outline drawn the other way round inside another is a hole.
 * A gradient is given as the colours of the corners, with the fill cut where that takes a corner.
 * False when the fill would take more triangles than one fill may.
 */
export function fillOutlines(
  target: Target,
  outlines: readonly (readonly number[])[],
  convex: boolean,
  color: ShapePaint,
  edge = true
): boolean {
  batchFor(target, color.bitmap);
  const vertices = target.positions.length / 2,
    indices = target.indices.length,
    max = GRAPHICS_SHAPE_LIMITS.maxFillTriangles;
  const closed = outlines.map(points => distinct(points, true)).filter(points => points.length >= 6);
  if (closed.length === 0) return true;
  if (closed.length === 1 && (convex || !outlineCrosses(closed[0]!)))
    (convex ? fillConvex : fillPolygon)(target, closed[0]!, color);
  else {
    const triangles = fillNonZero(closed, max);
    if (triangles === undefined) return false;
    addTriangles(target, triangles, color);
  }
  const bitmap = color.bitmap;
  const feather = edge && bitmap === undefined ? (color.feather ?? 0) : 0;
  let boundary: number[] | undefined;
  if (color.gradient !== undefined) {
    let pieces = takeTriangles(target, vertices, indices, feather > 0);
    // A convex outline is cut whole: each of the long triangles of its fan would be cut again by every ray and ring.
    if (convex && closed.length === 1 && pieces.length !== 0) {
      const points = closed[0]!;
      pieces = [{ points, edges: new Array<boolean>(points.length / 2).fill(true) }];
    }
    const cut = cutForGradient(pieces, color.gradient, max);
    boundary = cut.boundary;
    addTriangles(target, cut.triangles, color, boundary);
  }
  // An image that repeats is drawn no farther than this many of its pixels from its start: beyond it a frame cannot place it exactly.
  if (bitmap !== undefined)
    for (let i = 2 * vertices; i < target.uvs.length; i += 2)
      if (
        Math.abs(target.uvs[i]! * bitmap.width) > GRAPHICS_SHAPE_LIMITS.maxRepeatPixels ||
        Math.abs(target.uvs[i + 1]! * bitmap.height) > GRAPHICS_SHAPE_LIMITS.maxRepeatPixels
      )
        return false;
  if (feather > 0) featherEdges(target, vertices, indices, feather, boundary);
  return true;
}
/**
 * A band around the triangles from `firstIndex` on, whose vertices are those from `firstVertex` on, as wide as `width`,
 * that fades from their colour at their edge to nothing: what smooths an edge that would otherwise be a stair of pixels.
 * An edge of theirs is a side that only one of the triangles has; where two edges meet the band turns with them, no
 * farther out than twice its width.
 */
function featherEdges(
  target: Target,
  firstVertex: number,
  firstIndex: number,
  width: number,
  boundary?: readonly number[]
): void {
  const { positions: P, colors: C, uvs, indices: I } = target,
    last = I.length,
    inner = P.length / 2,
    count = inner - firstVertex;
  // Vertices at one place are one vertex here: the first of them that a triangle has. Each is looked up once.
  const places = new Places(P),
    known = new Int32Array(count).fill(-1),
    same = (v: number): number => {
      let first = known[v - firstVertex]!;
      if (first < 0) known[v - firstVertex] = first = places.at(P[2 * v]!, P[2 * v + 1]!, v);
      return first;
    };
  // The sides in the order they are met in: the corner of a triangle where each begins, and how many triangles have it.
  const sides = new Map<number, number>(),
    begins: number[] = [],
    times: number[] = [];
  for (let i = firstIndex; i + 2 < last; i += 3) {
    const mask = boundary === undefined ? 7 : (boundary[(i - firstIndex) / 3] ?? 7);
    if (mask === 0) continue;
    const a = same(I[i]!),
      b = same(I[i + 1]!),
      c = same(I[i + 2]!);
    if (a === b || b === c || c === a) continue;
    for (let k = 0; k < 3; k++) {
      if ((mask & (1 << k)) === 0) continue;
      const u = k === 0 ? a : k === 1 ? b : c,
        v = k === 0 ? b : k === 1 ? c : a,
        key = u < v ? (u - firstVertex) * count + v : (v - firstVertex) * count + u,
        side = sides.get(key);
      if (side !== undefined) {
        times[side] = times[side]! + 1;
        continue;
      }
      sides.set(key, times.length);
      begins.push(i + k);
      times.push(1);
    }
  }
  // The vertices on an edge in the order they are met in, with the normal of their first edge and the sum of all. `outer`
  // has the vertex that will lie outside of each. `edges` has the ends of each edge.
  const edges: number[] = [],
    at: number[] = [],
    firstX: number[] = [],
    firstY: number[] = [],
    sumX: number[] = [],
    sumY: number[] = [],
    outer = new Int32Array(count).fill(-1);
  for (let side = 0; side < times.length; side++) {
    if (times[side] !== 1) continue;
    const begin = begins[side]!,
      k = (begin - firstIndex) % 3,
      u = same(I[begin]!),
      v = same(I[k === 2 ? begin - 2 : begin + 1]!),
      w = same(I[k === 0 ? begin + 2 : begin - 1]!),
      dx = P[2 * v]! - P[2 * u]!,
      dy = P[2 * v + 1]! - P[2 * u + 1]!,
      length = Math.hypot(dx, dy);
    // The side's normal, pointing away from the triangle's third corner.
    let nx = dy / length,
      ny = -dx / length;
    if (nx * (P[2 * w]! - P[2 * u]!) + ny * (P[2 * w + 1]! - P[2 * u + 1]!) > 0) {
      nx = -nx;
      ny = -ny;
    }
    edges.push(u, v);
    for (let end = 0; end < 2; end++) {
      const vertex = end === 0 ? u : v,
        met = outer[vertex - firstVertex]! - inner;
      if (met < 0) {
        outer[vertex - firstVertex] = inner + at.length;
        at.push(vertex);
        firstX.push(nx);
        firstY.push(ny);
        sumX.push(nx);
        sumY.push(ny);
      } else {
        sumX[met] = sumX[met]! + nx;
        sumY[met] = sumY[met]! + ny;
      }
    }
  }
  for (let i = 0; i < at.length; i++) {
    const v = at[i]!;
    let nx = sumX[i]!,
      ny = sumY[i]!;
    const length = Math.hypot(nx, ny);
    if (length < 1e-6) {
      nx = firstX[i]!;
      ny = firstY[i]!;
    } else {
      nx /= length;
      ny /= length;
    }
    const reach = width / Math.max(0.5, nx * firstX[i]! + ny * firstY[i]!);
    P.push(P[2 * v]! + nx * reach, P[2 * v + 1]! + ny * reach);
    C.push(C[4 * v]!, C[4 * v + 1]!, C[4 * v + 2]!, 0);
    uvs.push(0.5, 0.5);
  }
  for (let i = 0; i < edges.length; i += 2) {
    const u = edges[i]!,
      v = edges[i + 1]!,
      outerV = outer[v - firstVertex]!;
    I.push(u, v, outerV, u, outerV, outer[u - firstVertex]!);
  }
}

/** The pieces of a line that its dashes cover, each a line of its own; undefined when there are too many. */
function dashPieces(points: readonly number[], loop: boolean, dash: readonly number[]): number[][] | undefined {
  const pattern = dash.length % 2 === 0 ? dash : [...dash, ...dash],
    count = points.length / 2,
    pieces: number[][] = [];
  let entry = 0,
    left = pattern[0]!,
    piece: number[] | undefined = [points[0]!, points[1]!];
  for (let i = 0; i + 1 < count || (loop && i < count); i++) {
    const ax = points[2 * i]!,
      ay = points[2 * i + 1]!,
      j = (i + 1) % count,
      bx = points[2 * j]!,
      by = points[2 * j + 1]!,
      length = Math.hypot(bx - ax, by - ay);
    let done = 0;
    while (length - done > left) {
      done += left;
      const x = ax + ((bx - ax) * done) / length,
        y = ay + ((by - ay) * done) / length;
      if (piece !== undefined) {
        piece.push(x, y);
        pieces.push(piece);
        piece = undefined;
        if (pieces.length > GRAPHICS_SHAPE_LIMITS.maxDashes) return undefined;
      } else piece = [x, y];
      entry = (entry + 1) % pattern.length;
      left = pattern[entry]!;
    }
    left -= length - done;
    if (piece !== undefined) piece.push(bx, by);
  }
  if (piece !== undefined && piece.length >= 4) pieces.push(piece);
  return pieces;
}
/**
 * A line of a width along points. Two pieces meet at a corner in one point on its inside, so a translucent line is not
 * darker there; its outside is a mitre, cut to a bevel when longer than `miterLimit` half-widths, a bevel or an arc.
 * An open line ends flat, in a half square or in a half circle. False when its dashes are more than a line may have.
 */
export function strokeLine(target: Target, line: readonly number[], closed: boolean, style: ShapeLine): boolean {
  const points = distinct(line, closed);
  if (points.length < 4 || style.width <= 0) return true;
  const loop = closed && points.length >= 6;
  if (style.dash === undefined) {
    strokeSolid(target, points, loop, style);
    return true;
  }
  const pieces = dashPieces(points, loop, style.dash);
  if (pieces === undefined) return false;
  for (const piece of pieces) {
    const part = distinct(piece, false);
    if (part.length >= 4) strokeSolid(target, part, false, style);
  }
  return true;
}
function strokeSolid(target: Target, points: readonly number[], loop: boolean, style: ShapeLine): void {
  batchFor(target, undefined);
  const count = points.length / 2,
    half = style.width / 2,
    segments = loop ? count : count - 1,
    arc = curveSegments(half, style.feather);
  const out: number[] = [],
    triangles: number[] = [];
  const add = (x: number, y: number): number => {
    out.push(x, y);
    return out.length / 2 - 1;
  };
  // Each piece's unit direction and length; its normal is that direction turned a quarter.
  const dx: number[] = [],
    dy: number[] = [],
    lengths: number[] = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % count,
      x = points[2 * j]! - points[2 * i]!,
      y = points[2 * j + 1]! - points[2 * i + 1]!,
      length = Math.hypot(x, y);
    dx.push(x / length);
    dy.push(y / length);
    lengths.push(length);
  }
  /** A fan about a centre from one direction to another, the short way round by `sweep` radians, between two vertices already there. */
  const fan = (
    hub: number,
    cx: number,
    cy: number,
    fromX: number,
    fromY: number,
    sweep: number,
    first: number,
    last: number
  ): void => {
    const steps = Math.max(1, Math.ceil((arc * Math.abs(sweep)) / (2 * Math.PI)));
    let before = first;
    for (let i = 1; i < steps; i++) {
      const angle = (sweep * i) / steps,
        cos = Math.cos(angle),
        sin = Math.sin(angle),
        now = add(cx + fromX * cos - fromY * sin, cy + fromX * sin + fromY * cos);
      triangles.push(hub, before, now);
      before = now;
    }
    triangles.push(hub, before, last);
  };
  // For each piece, the vertices on its normal's side and on the other, at its start and at its end.
  const startPlus: number[] = [],
    startMinus: number[] = [],
    endPlus: number[] = [],
    endMinus: number[] = [];
  for (let i = 0; i < count; i++) {
    const before = i > 0 ? i - 1 : loop ? segments - 1 : -1,
      after = i < segments ? i : loop ? 0 : -1,
      x = points[2 * i]!,
      y = points[2 * i + 1]!;
    if (before < 0 || after < 0) {
      // An end of an open line.
      const piece = before < 0 ? after : before,
        away = before < 0 ? -1 : 1,
        nx = -dy[piece]! * half,
        ny = dx[piece]! * half;
      const ex = style.caps === 'square' ? x + away * dx[piece]! * half : x,
        ey = style.caps === 'square' ? y + away * dy[piece]! * half : y;
      const plus = add(ex + nx, ey + ny),
        minus = add(ex - nx, ey - ny);
      if (before < 0) {
        startPlus[piece] = plus;
        startMinus[piece] = minus;
      } else {
        endPlus[piece] = plus;
        endMinus[piece] = minus;
      }
      if (style.caps === 'round') fan(add(x, y), x, y, nx, ny, away * -Math.PI, plus, minus);
      continue;
    }
    const ax = -dy[before]!,
      ay = dx[before]!,
      bx = -dy[after]!,
      by = dx[after]!,
      cross = dx[before]! * dy[after]! - dy[before]! * dx[after]!,
      dot = dx[before]! * dx[after]! + dy[before]! * dy[after]!;
    if (Math.abs(cross) < 1e-9 && dot > 0) {
      // Straight on: the two pieces share both vertices.
      endPlus[before] = startPlus[after] = add(x + ax * half, y + ay * half);
      endMinus[before] = startMinus[after] = add(x - ax * half, y - ay * half);
      continue;
    }
    if (Math.abs(cross) < 1e-9) {
      // Straight back: each piece ends square, and a round corner is a half circle about the point.
      const plus = (endPlus[before] = add(x + ax * half, y + ay * half)),
        minus = (endMinus[before] = add(x - ax * half, y - ay * half));
      startPlus[after] = minus;
      startMinus[after] = plus;
      if (style.joints === 'round') fan(add(x, y), x, y, ax * half, ay * half, -Math.PI, plus, minus);
      continue;
    }
    // The inside of the corner is on the normal's side when the line turns that way.
    const side = cross > 0 ? 1 : -1;
    let mx = ax + bx,
      my = ay + by;
    const length = Math.hypot(mx, my);
    mx /= length;
    my /= length;
    const ratio = 1 / (mx * ax + my * ay);
    // The inside point is kept on the pieces it joins, however sharp the corner.
    const reach = Math.min(ratio * half, Math.hypot(half, Math.min(lengths[before]!, lengths[after]!)));
    const inside = add(x + side * mx * reach, y + side * my * reach);
    const outA = add(x - side * ax * half, y - side * ay * half),
      outB = add(x - side * bx * half, y - side * by * half);
    if (side > 0) {
      endPlus[before] = inside;
      endMinus[before] = outA;
      startPlus[after] = inside;
      startMinus[after] = outB;
    } else {
      endMinus[before] = inside;
      endPlus[before] = outA;
      startMinus[after] = inside;
      startPlus[after] = outB;
    }
    if (style.joints === 'round')
      fan(inside, x, y, -side * ax * half, -side * ay * half, Math.atan2(cross, dot), outA, outB);
    else if (style.joints === 'miter' && ratio <= style.miterLimit) {
      const tip = add(x - side * mx * ratio * half, y - side * my * ratio * half);
      triangles.push(inside, outA, tip, inside, tip, outB);
    } else triangles.push(inside, outA, outB);
  }
  for (let i = 0; i < segments; i++)
    triangles.push(startPlus[i]!, startMinus[i]!, endMinus[i]!, startPlus[i]!, endMinus[i]!, endPlus[i]!);
  const vertices = target.positions.length / 2,
    first = paint(target, out, style),
    from = target.indices.length;
  for (const index of triangles) target.indices.push(first + index);
  const feather = style.bitmap === undefined && style.feather !== undefined && style.feather > 0 ? style.feather : 0;
  // A line of a gradient is cut as a fill of one is.
  let boundary: number[] | undefined;
  if (style.gradient !== undefined) {
    const pieces = takeTriangles(target, vertices, from, feather > 0),
      cut = cutForGradient(pieces, style.gradient, GRAPHICS_SHAPE_LIMITS.maxFillTriangles);
    boundary = cut.boundary;
    addTriangles(target, cut.triangles, style, boundary);
  }
  if (feather > 0) featherEdges(target, vertices, from, feather, boundary);
}

/**
 * How fine the curves of a shape with this soft edge are, against those of a shape without one. An edge narrower than a
 * unit is meant for a screen with more than one pixel to the unit, where a piece a quarter unit off shows as a side.
 */
const fineness = (feather: number): number => (feather > 0 ? Math.min(1, feather) : 1);
/**
 * How many straight pieces a circle of this radius is drawn with: each is within a quarter unit of the curve, and under
 * a soft edge narrower than a unit within a quarter of the edge's width.
 */
export function curveSegments(radius: number, feather = 0): number {
  return circleSides(radius, 0.25 * fineness(feather));
}
/** The cosine and sine of a quarter-turn multiple are whole numbers here, so an extreme of a circle is where it is told. */
function unitAt(step: number, count: number): [number, number] {
  const quarter = (4 * step) / count;
  if (Number.isInteger(quarter))
    return [[1, 0, -1, 0][((quarter % 4) + 4) % 4]!, [0, 1, 0, -1][((quarter % 4) + 4) % 4]!];
  const angle = (2 * Math.PI * step) / count;
  return [Math.cos(angle), Math.sin(angle)];
}
/** An ellipse as an outline, starting at its right and going on through its bottom. */
export function ellipseOutline(cx: number, cy: number, rx: number, ry: number, feather = 0): number[] {
  const count = curveSegments(Math.max(rx, ry), feather),
    out: number[] = [];
  for (let i = 0; i < count; i++) {
    const [cos, sin] = unitAt(i, count);
    out.push(cx + rx * cos, cy + ry * sin);
  }
  return out;
}
/** A rectangle whose corners are quarter ellipses of the two radii. */
export function roundRectOutline(
  x: number,
  y: number,
  width: number,
  height: number,
  rx: number,
  ry: number,
  feather = 0
): number[] {
  if (rx <= 0 || ry <= 0) return [x, y, x + width, y, x + width, y + height, x, y + height];
  const count = curveSegments(Math.max(rx, ry), feather) / 4,
    out: number[] = [];
  // Each corner is a quarter of the ellipse, from the top right round through the bottom to the top left.
  const corners: [number, number, number][] = [
    [x + width - rx, y + ry, 3],
    [x + width - rx, y + height - ry, 0],
    [x + rx, y + height - ry, 1],
    [x + rx, y + ry, 2]
  ];
  for (const [cx, cy, quarter] of corners)
    for (let i = 0; i <= count; i++) {
      const [cos, sin] = unitAt(quarter * count + i, 4 * count);
      out.push(cx + rx * cos, cy + ry * sin);
    }
  return out;
}
/** The points of an arc after its first, which the caller has already placed. */
export function arcPoints(
  cx: number,
  cy: number,
  radius: number,
  start: number,
  end: number,
  anticlockwise: boolean,
  feather = 0
): number[] {
  let sweep = end - start;
  const turn = 2 * Math.PI;
  if (anticlockwise) {
    if (sweep > 0) sweep -= turn * Math.ceil(sweep / turn);
    if (sweep === 0 && end !== start) sweep = -turn;
  } else {
    if (sweep < 0) sweep += turn * Math.ceil(-sweep / turn);
    if (sweep === 0 && end !== start) sweep = turn;
  }
  if (Math.abs(end - start) >= turn) sweep = anticlockwise ? -turn : turn;
  const count = Math.max(1, Math.ceil((curveSegments(radius, feather) * Math.abs(sweep)) / turn)),
    out: number[] = [];
  for (let i = 1; i <= count; i++) {
    const angle = start + (sweep * i) / count;
    out.push(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }
  return out;
}
/** The points of a curve of two or three control points after its first, which is `from`. */
export function bezierPoints(
  from: readonly [number, number],
  controls: readonly number[],
  to: readonly [number, number],
  feather = 0
): number[] {
  const xs = [from[0], ...controls.filter((_, i) => i % 2 === 0), to[0]],
    ys = [from[1], ...controls.filter((_, i) => i % 2 === 1), to[1]];
  let length = 0;
  for (let i = 1; i < xs.length; i++) length += Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!);
  // Twice as many pieces lie four times as near to the curve.
  const count = Math.max(4, Math.min(96, Math.ceil(length / 6 / Math.sqrt(fineness(feather))))),
    out: number[] = [];
  for (let step = 1; step <= count; step++) {
    const t = step / count,
      px = xs.slice(),
      py = ys.slice();
    for (let level = px.length - 1; level > 0; level--)
      for (let i = 0; i < level; i++) {
        px[i] = px[i]! + (px[i + 1]! - px[i]!) * t;
        py[i] = py[i]! + (py[i + 1]! - py[i]!) * t;
      }
    out.push(px[0]!, py[0]!);
  }
  // The last point is the end itself, not a sum that comes close to it.
  out[out.length - 2] = to[0];
  out[out.length - 1] = to[1];
  return out;
}

/** A shape drawn at once: its fill under its line. False when it is more than a fill or a line may be. */
export function addOutline(
  target: Target,
  outline: readonly number[],
  convex: boolean,
  fill: ShapePaint | undefined,
  line: ShapeLine | undefined
): boolean {
  // A fill under a line has its edge under the line, which smooths its own.
  return (
    (fill === undefined || fillOutlines(target, [outline], convex, fill, line === undefined)) &&
    (line === undefined || strokeLine(target, outline, true, line))
  );
}
/** The triangles of a path: its parts filled together as closed outlines, then each lined, closed only where its ends meet. */
export function addPath(target: Target, path: ShapePath): boolean {
  if (path.fill !== undefined && !fillOutlines(target, path.subpaths, false, path.fill, path.line === undefined))
    return false;
  if (path.line !== undefined)
    for (const points of path.subpaths) {
      const n = points.length;
      if (!strokeLine(target, points, n >= 6 && points[0] === points[n - 2] && points[1] === points[n - 1], path.line))
        return false;
    }
  return true;
}
/** Whether a drawing of this many vertices and indices is one a node may hold. */
export function shapeFits(vertices: number, indices: number): boolean {
  return (
    vertices <= GRAPHICS_SHAPE_LIMITS.maxVertices &&
    indices <= GRAPHICS_SHAPE_LIMITS.maxIndices &&
    88 * vertices + 4 * indices <= GRAPHICS_SHAPE_LIMITS.maxLogicalBytes
  );
}

// Shapes drawn the same way, on any number of nodes, are one geometry: a frame admits 4,096 of them. What is kept here
// names no image: a drawing that was cleared long ago would keep the picture it was filled with, and all that holds.
interface KeptDrawing {
  /** What it was made from, to tell a true match of its key from a chance one. Only a batch over an image has `uvs`. */
  readonly batches: readonly {
    readonly positions: readonly number[];
    readonly colors: readonly number[];
    readonly indices: readonly number[];
    readonly uvs: readonly number[] | undefined;
  }[];
  readonly shape: ResolvedShape;
  /** How many numbers all of that is. */
  readonly size: number;
}
/** The drawings kept, the one asked for longest ago first. */
const shared = new Map<string, KeptDrawing>();
/** How many of them there may be, and how many numbers together: a big shape that is another in every frame adds up fast. */
const KEPT_DRAWINGS = 512,
  KEPT_NUMBERS = 1 << 20;
let keptNumbers = 0;
/** Keeps a drawing as the one asked for last, and lets those go that were asked for longest ago while there is too much. */
function keepDrawing(key: string, kept: KeptDrawing): void {
  keptNumbers += kept.size - (shared.get(key)?.size ?? 0);
  shared.delete(key);
  shared.set(key, kept);
  for (const [old, { size }] of shared) {
    if (old === key || (shared.size <= KEPT_DRAWINGS && keptNumbers <= KEPT_NUMBERS)) return;
    shared.delete(old);
    keptNumbers -= size;
  }
}
function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function sameDrawing({ batches: made }: KeptDrawing, batches: readonly ShapeBatch[]): boolean {
  if (made.length !== batches.length) return false;
  for (let i = 0; i < made.length; i++) {
    const a = made[i]!,
      b = batches[i]!;
    if (
      (a.uvs === undefined) !== (b.bitmap === undefined) ||
      !sameNumbers(a.positions, b.positions) ||
      !sameNumbers(a.colors, b.colors) ||
      !sameNumbers(a.indices, b.indices) ||
      (a.uvs !== undefined && !sameNumbers(a.uvs, b.uvs))
    )
      return false;
  }
  return true;
}
/** Whether a drawing is one a node may hold: every batch within what one geometry takes, and no more batches than a node has. */
export function drawingFits(drawing: ShapeDrawing): boolean {
  if (drawing.done.length >= GRAPHICS_SHAPE_LIMITS.maxBatches) return false;
  return shapeFits(drawing.positions.length / 2, drawing.indices.length);
}
/** Mixes how many numbers a list has into a hash, and four of them in every `step`, as they are in single precision. */
function mix(hash: number, list: readonly number[], step: number): number {
  const length = list.length,
    words = new Int32Array(new Float32Array(list).buffer),
    end = length - 3;
  let mixed = (31 * hash + length) | 0,
    i = 0;
  // No sum here is beyond the whole numbers that a double has exactly.
  for (; i < end; i += step)
    mixed = (31 * (31 * (31 * (31 * mixed + words[i]!) + words[i + 1]!) + words[i + 2]!) + words[i + 3]!) | 0;
  for (; i < length; i++) mixed = (31 * mixed + words[i]!) | 0;
  return mixed;
}
/** The geometries and bounds of a node's shapes, or undefined while they hold no triangle. */
export function resolveShape(shape: ShapeState): ResolvedShape | undefined {
  if (shape.resolved !== undefined) return shape.resolved;
  let target: ShapeDrawing = shape;
  if (shape.path !== undefined) {
    target = copyDrawing(shape);
    // A path still being drawn that has grown past what a node may hold is not drawn; Graphics refuses it when it is finished.
    if (!addPath(target, shape.path) || !drawingFits(target)) target = shape;
  }
  const batches = [...target.done, target].filter(
    batch => batch.indices.length !== 0 && shapeFits(batch.positions.length / 2, batch.indices.length)
  );
  if (batches.length === 0) return undefined;
  // Two drawings are the same when their numbers are. A key of all the numbers written out would be as long as the
  // drawing each time it changes; a short key is mixed from them instead, and a match is checked number by number.
  let count = 0,
    hash = 0;
  for (const { positions, colors, indices, uvs, bitmap } of batches) {
    const lists = [positions, colors, indices];
    if (bitmap !== undefined) lists.push(uvs);
    // Drawings that differ do so in places. Of the colours one vertex in four is mixed in, and few of the indices.
    for (let i = 0; i < lists.length; i++) {
      hash = mix(hash, lists[i]!, [4, 16, 64, 4][i]!);
      count += lists[i]!.length;
    }
  }
  const key = count + ':' + hash;
  let kept = shared.get(key);
  // A key that matches a different drawing is not that drawing: it is made anew and takes the key.
  if (kept !== undefined && !sameDrawing(kept, batches)) kept = undefined;
  if (kept === undefined) {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    const parts: ResolvedPart[] = [];
    for (const { positions, colors, uvs, indices } of batches) {
      const vertices = positions.length / 2;
      for (let i = 0; i < positions.length; i += 2) {
        const x = positions[i]!,
          y = positions[i + 1]!;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
      parts.push(
        Object.freeze({
          bitmap: undefined,
          geometry: createSharedGeometry2D({
            positions: Float64Array.from(positions),
            uvs: Float64Array.from(uvs),
            lightColors: Float64Array.from(colors),
            darkColors: new Float64Array(3 * vertices),
            indices: vertices > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices)
          })
        })
      );
    }
    kept = {
      batches: batches.map(batch => ({
        positions: batch.positions.slice(),
        colors: batch.colors.slice(),
        indices: batch.indices.slice(),
        uvs: batch.bitmap === undefined ? undefined : batch.uvs.slice()
      })),
      shape: Object.freeze({
        parts: Object.freeze(parts),
        bounds: Object.freeze({ x: left, y: top, width: right - left, height: bottom - top })
      }),
      size: count
    };
  }
  keepDrawing(key, kept);
  const { parts, bounds } = kept.shape;
  shape.resolved = batches.every(({ bitmap }) => bitmap === undefined)
    ? kept.shape
    : Object.freeze({
        parts: Object.freeze(parts.map(({ geometry }, i) => Object.freeze({ geometry, bitmap: batches[i]!.bitmap }))),
        bounds
      });
  return shape.resolved;
}

// A mask of vector shapes: what a Sprite's Graphics covers, as an image of its alpha that the effect group of the
// masked node multiplies what it draws by, as it multiplies by a bitmap mask. The image is drawn here, on the CPU, at
// the size the masked node is seen at, and kept while the mask's drawing and that size stay the same. A mask that only
// moves, or grows or shrinks evenly by less than an eighth of an octave, keeps its image too, placed and stretched: a
// mask that moves or grows a little each frame is drawn again only now and then, not every frame.

/** The image of a mask, the region of it that is whole, and where it lies in the masked node's units. */
export interface ShapeMaskImage {
  readonly image: ImageData2D;
  readonly region: {
    readonly packed: Rectangle2D;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
    readonly trimX: 0;
    readonly trimY: 0;
    readonly quarterTurn: 0;
  };
  readonly rect: Rectangle2D;
}
/** The most pixels a side of a mask's image has, and how many samples a pixel takes on each side. */
export const SHAPE_MASK_LIMITS = Object.freeze({ maxEdge: 2048, samples: 4 });

interface KeptMask {
  /** The drawing, its rectangles and the density it was drawn at: what must be the same for the image to be kept. */
  readonly key: string;
  /** The placement it was drawn at. */
  readonly matrix: Matrix2D;
  readonly value: ShapeMaskImage;
}
const keptMasks = new WeakMap<object, KeptMask>();
/** A disposed mask keeps no image, even while the application still holds the node. */
export function forgetShapeMaskImage(mask: object): void {
  keptMasks.delete(mask);
}
/** How far an even change of size may go before the image is drawn again: an eighth of an octave either way. */
const STRETCH = 2 ** (1 / 8);
/**
 * The image kept for a mask placed by `matrix` instead of the matrix it was drawn at: the same when nothing changed, moved
 * when only the place changed, and moved and stretched when the size changed evenly and a little. Undefined otherwise.
 */
function reuse(kept: KeptMask, matrix: Matrix2D): ShapeMaskImage | undefined {
  const old = kept.matrix;
  if (
    old.a === matrix.a &&
    old.b === matrix.b &&
    old.c === matrix.c &&
    old.d === matrix.d &&
    old.tx === matrix.tx &&
    old.ty === matrix.ty
  )
    return kept.value;
  // A mask that covers nothing covers nothing wherever it is.
  if (kept.value === EMPTY) return EMPTY;
  // The new linear part must be the old one times one ratio.
  const pick = Math.abs(old.a) >= Math.abs(old.b) ? 'a' : 'b',
    ratio = old[pick] === 0 ? NaN : matrix[pick] / old[pick];
  if (!(ratio >= 1 / STRETCH && ratio <= STRETCH)) return undefined;
  const near = (x: number, y: number): boolean => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  if (
    !near(matrix.a, ratio * old.a) ||
    !near(matrix.b, ratio * old.b) ||
    !near(matrix.c, ratio * old.c) ||
    !near(matrix.d, ratio * old.d)
  )
    return undefined;
  const rect = kept.value.rect;
  // A point drawn at p = L q + t is now at r L q + t' = r (p - t) + t'.
  return Object.freeze({
    image: kept.value.image,
    region: kept.value.region,
    rect: Object.freeze({
      x: ratio * (rect.x - old.tx) + matrix.tx,
      y: ratio * (rect.y - old.ty) + matrix.ty,
      width: ratio * rect.width,
      height: ratio * rect.height
    })
  });
}
// The geometry of a drawing is one object for as long as the drawing is the same; its number stands for it in a key.
const geometryNumbers = new WeakMap<object, number>();
let nextGeometry = 1;
const geometryNumber = ({ geometry, bitmap }: ResolvedPart): string => {
  let number = geometryNumbers.get(geometry);
  if (number === undefined) geometryNumbers.set(geometry, (number = nextGeometry++));
  // A part over an image covers where it is drawn, whichever image that is.
  return bitmap === undefined ? `${number}` : `${number}i`;
};

function regionOf(width: number, height: number): ShapeMaskImage['region'] {
  return Object.freeze({
    packed: Object.freeze({ x: 0, y: 0, width, height }),
    logicalWidth: width,
    logicalHeight: height,
    trimX: 0 as const,
    trimY: 0 as const,
    quarterTurn: 0 as const
  });
}
/** A mask that covers nothing: everything under it is hidden. */
const EMPTY: ShapeMaskImage = Object.freeze({
  image: createImageData2D({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 0]) }),
  region: regionOf(1, 1),
  rect: Object.freeze({ x: 0, y: 0, width: 1, height: 1 })
});

/**
 * The image of what a mask draws, its filled rectangles and its drawing placed by `matrix` in the masked node's units,
 * at `scale` pixels to a unit of that node. `mask` is what the image is kept for.
 */
export function shapeMaskImage(
  mask: object,
  primitives: readonly { readonly rect: Rectangle2D; readonly alpha: number }[],
  shape: ResolvedShape | undefined,
  matrix: Matrix2D,
  scale: number
): ShapeMaskImage {
  // A size that changes a little keeps its image: it is taken in steps of a quarter of a power of two.
  const wanted = Math.max(1e-6, Number.isFinite(scale) && scale > 0 ? scale : 1),
    step = 2 ** (Math.round(4 * Math.log2(wanted)) / 4);
  const key = [
    (shape?.parts ?? []).map(geometryNumber).join('+'),
    step,
    ...primitives.flatMap(({ rect, alpha }) => [rect.x, rect.y, rect.width, rect.height, alpha])
  ].join(',');
  const before = keptMasks.get(mask);
  if (before !== undefined && before.key === key) {
    const kept = reuse(before, matrix);
    if (kept !== undefined) return kept;
  }
  // Each triangle as x, y of its corners in the masked node's units, and the alpha of each corner.
  const points: number[] = [],
    alphas: number[] = [];
  const place = (x: number, y: number, alpha: number): void => {
    points.push(matrix.a * x + matrix.c * y + matrix.tx, matrix.b * x + matrix.d * y + matrix.ty);
    alphas.push(alpha);
  };
  for (const { rect, alpha } of primitives) {
    const right = rect.x + rect.width,
      bottom = rect.y + rect.height;
    for (const [x, y] of [
      [rect.x, rect.y],
      [right, rect.y],
      [right, bottom],
      [rect.x, rect.y],
      [right, bottom],
      [rect.x, bottom]
    ] as const)
      place(x, y, alpha);
  }
  for (const part of shape?.parts ?? []) {
    const { positions, lightColors, indices } = part.geometry;
    // A part over an image covers where it is drawn; the image's own alpha does not count.
    for (const index of indices)
      place(
        positions[2 * index]!,
        positions[2 * index + 1]!,
        part.bitmap === undefined ? lightColors[4 * index + 3]! : 1
      );
  }
  if (points.length === 0) return remember(mask, key, matrix, EMPTY);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    left = Math.min(left, points[i]!);
    right = Math.max(right, points[i]!);
    top = Math.min(top, points[i + 1]!);
    bottom = Math.max(bottom, points[i + 1]!);
  }
  const width = right - left,
    height = bottom - top;
  if (!(width > 0) || !(height > 0)) return remember(mask, key, matrix, EMPTY);
  const fit = Math.min(step, SHAPE_MASK_LIMITS.maxEdge / width, SHAPE_MASK_LIMITS.maxEdge / height),
    columns = Math.max(1, Math.ceil(width * fit)),
    rows = Math.max(1, Math.ceil(height * fit));
  const value = Object.freeze({
    image: createImageData2D({
      width: columns,
      height: rows,
      pixels: rasterize(points, alphas, left, top, width, height, columns, rows)
    }),
    region: regionOf(columns, rows),
    rect: Object.freeze({ x: left, y: top, width, height })
  });
  return remember(mask, key, matrix, value);
}
function remember(mask: object, key: string, matrix: Matrix2D, value: ShapeMaskImage): ShapeMaskImage {
  keptMasks.set(mask, {
    key,
    matrix: Object.freeze({ a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, tx: matrix.tx, ty: matrix.ty }),
    value
  });
  return value;
}

/**
 * The alpha the triangles cover in each pixel of a grid over a rectangle: each pixel is sampled at a grid of points,
 * each sample takes the triangles over it one upon another, and the pixel is the mean of its samples. Red, green
 * and blue are white.
 *
 * Scripts are not compiled in a native player for iOS, where a mask as large as a hand took a second when each sample
 * was asked about each triangle. So the sides of a triangle tell which samples of a row are in it for sure, and those of
 * an opaque one are filled at once. Only those too near to a side for that are asked one by one.
 */
function rasterize(
  points: readonly number[],
  alphas: readonly number[],
  left: number,
  top: number,
  width: number,
  height: number,
  columns: number,
  rows: number
): Uint8Array<ArrayBuffer> {
  const n = SHAPE_MASK_LIMITS.samples,
    across = columns * n,
    down = rows * n,
    sx = across / width,
    sy = down / height;
  const cover = new Float32Array(across * down),
    // For each row of samples: from where on and up to where any may be covered, and a run of them that are wholly.
    first = new Int32Array(down).fill(across),
    end = new Int32Array(down),
    wholeFrom = new Int32Array(down),
    wholeTo = new Int32Array(down);
  const addWhole = (y: number, from: number, to: number): void => {
    if (from <= wholeTo[y]! && to >= wholeFrom[y]!) {
      if (from < wholeFrom[y]!) wholeFrom[y] = from;
      if (to > wholeTo[y]!) wholeTo[y] = to;
    } else if (to - from > wholeTo[y]! - wholeFrom[y]!) {
      wholeFrom[y] = from;
      wholeTo[y] = to;
    }
  };
  for (let t = 0; t < points.length; t += 6) {
    const ax = (points[t]! - left) * sx,
      ay = (points[t + 1]! - top) * sy,
      bx = (points[t + 2]! - left) * sx,
      by = (points[t + 3]! - top) * sy,
      cx = (points[t + 4]! - left) * sx,
      cy = (points[t + 5]! - top) * sy,
      alphaA = alphas[t / 2]!,
      alphaB = alphas[t / 2 + 1]!,
      alphaC = alphas[t / 2 + 2]!;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area === 0 || !Number.isFinite(area)) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))),
      x1 = Math.min(across - 1, Math.ceil(Math.max(ax, bx, cx))),
      y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))),
      y1 = Math.min(down - 1, Math.ceil(Math.max(ay, by, cy))),
      isOpaque = alphaA === 1 && alphaB === 1 && alphaC === 1;
    // The share of a corner at a sample is `base + px * alongX + py * alongY` parts of the area. It is rounded there and
    // below, by a hundredth of `near` at most, as no corner is further away than the sides of the grid.
    const turn = area > 0 ? 1 : -1,
      alongX = [turn * (by - cy), turn * (cy - ay), turn * (ay - by)],
      alongY = [turn * (cx - bx), turn * (ax - cx), turn * (bx - ax)],
      base = [turn * (bx * cy - by * cx), turn * (cx * ay - cy * ax), turn * (ax * by - ay * bx)],
      near = 1e-12 * (across + down) ** 2;
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      // The samples that may be in the triangle, and those that are for sure.
      let from = x0,
        to = x1,
        sureFrom = x0,
        sureTo = x1;
      for (let i = 0; i < 3; i++) {
        const step = alongX[i]!,
          share = base[i]! + py * alongY[i]!;
        if (Math.abs(step) * across < near) {
          // The side runs along the row.
          if (share < 2 * near) sureTo = -1;
          if (share < -2 * near) to = -1;
          continue;
        }
        const side = -share / step - 0.5,
          off = near / Math.abs(step);
        if (step > 0) {
          from = Math.max(from, Math.ceil(side - off));
          sureFrom = Math.max(sureFrom, Math.ceil(side + off));
        } else {
          to = Math.min(to, Math.floor(side + off));
          sureTo = Math.min(sureTo, Math.floor(side - off));
        }
      }
      if (from > to) continue;
      const row = y * across;
      if (from < first[y]!) first[y] = from;
      if (to >= end[y]!) end[y] = to + 1;
      for (let x = from; x <= to; x++) {
        if (isOpaque && x === sureFrom && x <= sureTo) {
          cover.fill(1, row + x, row + sureTo + 1);
          addWhole(y, x, sureTo + 1);
          x = sureTo;
          continue;
        }
        const px = x + 0.5;
        // Where the sample is between the corners; a sample on a side shared by two triangles is in one of them.
        const wa = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area,
          wb = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        if ((wa === 0 && !edgeOwns(bx, by, cx, cy, area)) || (wb === 0 && !edgeOwns(cx, cy, ax, ay, area))) continue;
        if (wc === 0 && !edgeOwns(ax, ay, bx, by, area)) continue;
        const mixed = wa * alphaA + wb * alphaB + wc * alphaC,
          alpha = mixed > 1 ? 1 : mixed > 0 ? mixed : 0,
          before = cover[row + x]!;
        cover[row + x] = before + alpha * (1 - before);
        if (isOpaque) addWhole(y, x, x + 1);
      }
    }
  }
  const pixels = new Uint8Array(4 * columns * rows).fill(255);
  for (let row = 0; row < rows; row++) {
    let begin = across,
      stop = 0,
      from = 0,
      to = across;
    for (let y = row * n; y < row * n + n; y++) {
      begin = Math.min(begin, first[y]!);
      stop = Math.max(stop, end[y]!);
      from = Math.max(from, wholeFrom[y]!);
      to = Math.min(to, wholeTo[y]!);
    }
    for (let column = 0; column < columns; column++) {
      const x = column * n;
      // Wholly covered pixels are there already.
      if (x >= from && x + n <= to) {
        column = Math.floor(to / n) - 1;
        continue;
      }
      let sum = 0;
      if (x + n > begin && x < stop)
        for (let y = row * n; y < row * n + n; y++) for (let i = 0; i < n; i++) sum += cover[y * across + x + i]!;
      pixels[4 * (row * columns + column) + 3] = Math.round((255 * sum) / (n * n));
    }
  }
  return pixels;
}
/** The top-left rule: a sample exactly on a side belongs to the triangle on one side of it only. */
function edgeOwns(fromX: number, fromY: number, toX: number, toY: number, area: number): boolean {
  const dx = toX - fromX,
    dy = toY - fromY;
  // With the corners made to run one way, a top side runs along x and a left side runs down.
  const sign = area > 0 ? 1 : -1;
  return sign * dy < 0 || (dy === 0 && sign * dx > 0);
}
