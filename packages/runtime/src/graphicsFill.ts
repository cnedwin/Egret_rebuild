// SPDX-License-Identifier: Apache-2.0
// Filling for Graphics beyond one simple outline: the non-zero rule over any number of outlines, so that holes and
// outlines that cross themselves are filled as a canvas fills them, and gradients, which are given as vertex colours.

import { decodeSRGBByte } from '@egret/contracts';

export interface GradientStop {
  readonly offset: number;
  readonly color: number;
  readonly alpha: number;
}
/**
 * A gradient as the map from a node's units to its own: `u = a·x + c·y + tx` and `v = b·x + d·y + ty`. A linear gradient
 * runs from u = 0 to u = 1; a radial one from the point u = v = 0 to the circle of radius 1.
 */
export interface ShapeGradient {
  readonly radial: boolean;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
  readonly stops: readonly GradientStop[];
}

/**
 * The linear-light value of an sRGB value from 0 to 255 that need not be whole: between the two bytes it lies between,
 * read from the written table. A power here would differ in its last bit from one engine of JavaScript to another.
 */
function toLinear(value: number): number {
  const low = Math.floor(value);
  if (low >= 255) return decodeSRGBByte(255);
  if (low < 0) return decodeSRGBByte(0);
  const from = decodeSRGBByte(low);
  return from + (decodeSRGBByte(low + 1) - from) * (value - low);
}
/** The linear-light red, green and blue and the alpha of a gradient at a point. Stops are mixed as sRGB values, as a canvas mixes them. */
export function gradientColor(gradient: ShapeGradient, x: number, y: number, out: number[], at = 0): void {
  const u = gradient.a * x + gradient.c * y + gradient.tx;
  let t = gradient.radial ? Math.hypot(u, gradient.b * x + gradient.d * y + gradient.ty) : u;
  const stops = gradient.stops,
    last = stops.length - 1;
  if (!(t > 0)) t = 0;
  else if (t > 1) t = 1;
  let i = 0;
  while (i < last && stops[i + 1]!.offset <= t) i++;
  const from = stops[i]!;
  let color = from.color,
    alpha = from.alpha,
    r = (color >> 16) & 255,
    g = (color >> 8) & 255,
    b = color & 255;
  if (i < last && t > from.offset) {
    const to = stops[i + 1]!,
      f = (t - from.offset) / (to.offset - from.offset);
    color = to.color;
    r += (((color >> 16) & 255) - r) * f;
    g += (((color >> 8) & 255) - g) * f;
    b += ((color & 255) - b) * f;
    alpha += (to.alpha - alpha) * f;
  }
  out[at] = toLinear(r);
  out[at + 1] = toLinear(g);
  out[at + 2] = toLinear(b);
  out[at + 3] = alpha;
}

/** Whether an outline, taken as closed, has two sides that cross. */
export function outlineCrosses(points: readonly number[]): boolean {
  const count = points.length / 2;
  for (let i = 0; i < count; i++) {
    const ax = points[2 * i]!,
      ay = points[2 * i + 1]!,
      bx = points[2 * ((i + 1) % count)]!,
      by = points[2 * ((i + 1) % count) + 1]!;
    const left = Math.min(ax, bx),
      right = Math.max(ax, bx),
      top = Math.min(ay, by),
      bottom = Math.max(ay, by);
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue;
      const cx = points[2 * j]!,
        cy = points[2 * j + 1]!,
        dx = points[2 * ((j + 1) % count)]!,
        dy = points[2 * ((j + 1) % count) + 1]!;
      if (Math.max(cx, dx) < left || Math.min(cx, dx) > right || Math.max(cy, dy) < top || Math.min(cy, dy) > bottom)
        continue;
      const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax),
        d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx),
        d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
      // A corner that lies on another side, or sides that run along each other, is left to the non-zero fill too.
      if (d1 === 0 || d2 === 0 || d3 === 0 || d4 === 0) return true;
    }
  }
  return false;
}

/**
 * The triangles of what closed outlines cover by the non-zero rule, as x, y of each corner, three corners to a
 * triangle; undefined when there would be more than `maxTriangles`. The plane is cut into bands at every corner and
 * crossing; in a band no two sides cross, so what is inside lies between pairs of sides. Triangles that meet along a
 * band's edge share every corner on it, so no seam opens between bands under any transform.
 */
export function fillNonZero(outlines: readonly (readonly number[])[], maxTriangles: number): number[] | undefined {
  const x0: number[] = [],
    y0: number[] = [],
    x1: number[] = [],
    y1: number[] = [],
    turn: number[] = [];
  for (const points of outlines) {
    const count = points.length / 2;
    if (count < 3) continue;
    for (let i = 0; i < count; i++) {
      const ax = points[2 * i]!,
        ay = points[2 * i + 1]!,
        j = (i + 1) % count,
        bx = points[2 * j]!,
        by = points[2 * j + 1]!;
      if (ay === by) continue;
      if (ay < by) {
        x0.push(ax);
        y0.push(ay);
        x1.push(bx);
        y1.push(by);
        turn.push(1);
      } else {
        x0.push(bx);
        y0.push(by);
        x1.push(ax);
        y1.push(ay);
        turn.push(-1);
      }
    }
  }
  const edges = x0.length;
  if (edges === 0) return [];
  const order: number[] = [];
  for (let i = 0; i < edges; i++) order.push(i);
  order.sort((p, q) => y0[p]! - y0[q]!);
  const levels = new Set<number>();
  for (let i = 0; i < edges; i++) {
    levels.add(y0[i]!);
    levels.add(y1[i]!);
  }
  for (let p = 0; p < edges; p++) {
    const i = order[p]!,
      bottom = y1[i]!,
      si = (x1[i]! - x0[i]!) / (bottom - y0[i]!),
      li = Math.min(x0[i]!, x1[i]!),
      ri = Math.max(x0[i]!, x1[i]!);
    for (let q = p + 1; q < edges; q++) {
      const j = order[q]!;
      if (y0[j]! >= bottom) break;
      if (Math.max(x0[j]!, x1[j]!) < li || Math.min(x0[j]!, x1[j]!) > ri) continue;
      const sj = (x1[j]! - x0[j]!) / (y1[j]! - y0[j]!);
      if (si === sj) continue;
      const y = (x0[j]! - x0[i]! + y0[i]! * si - y0[j]! * sj) / (si - sj);
      if (y > y0[j]! && y < bottom && y < y1[j]!) levels.add(y);
    }
  }
  // Levels closer than stored coordinates can tell apart are one level, and every side ends on a level, so that no
  // band is thinner than a stored coordinate can say.
  let reach = 1;
  for (let i = 0; i < edges; i++)
    reach = Math.max(reach, Math.abs(y0[i]!), Math.abs(y1[i]!), Math.abs(x0[i]!), Math.abs(x1[i]!));
  const ys: number[] = [];
  for (const y of [...levels].sort((p, q) => p - q))
    if (ys.length === 0 || y - ys[ys.length - 1]! > reach * 1e-6) ys.push(y);
  const level = (y: number): number => {
    let low = 0,
      high = ys.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (ys[middle]! <= y) low = middle;
      else high = middle - 1;
    }
    return ys[low]!;
  };
  for (let i = 0; i < edges; i++) {
    y0[i] = level(y0[i]!);
    y1[i] = level(y1[i]!);
  }
  const bands = ys.length - 1;
  const at = (edge: number, y: number): number =>
    y === y0[edge]
      ? x0[edge]!
      : y === y1[edge]
        ? x1[edge]!
        : x0[edge]! + ((y - y0[edge]!) * (x1[edge]! - x0[edge]!)) / (y1[edge]! - y0[edge]!);
  // For each band, the spans inside it: left and right at its top, then left and right at its bottom.
  const spans: number[][] = [],
    corners: number[][] = [];
  for (let k = 0; k <= bands; k++) corners.push([]);
  let active: number[] = [],
    next = 0,
    total = 0;
  for (let k = 0; k < bands; k++) {
    const top = ys[k]!,
      bottom = ys[k + 1]!;
    active = active.filter(edge => y1[edge]! > top);
    while (next < edges && y0[order[next]!]! <= top) {
      if (y1[order[next]!]! > top) active.push(order[next]!);
      next++;
    }
    const here = active
      .map(edge => {
        const xt = at(edge, top),
          xb = at(edge, bottom);
        return { edge, xt, xb, middle: (xt + xb) / 2 };
      })
      .sort((p, q) => p.middle - q.middle || p.xb - q.xb);
    const band: number[] = [];
    let winding = 0,
      left = here[0];
    for (const side of here) {
      const before = winding;
      winding += turn[side.edge]!;
      if (before === 0 && winding !== 0) left = side;
      else if (before !== 0 && winding === 0 && (left!.xt !== side.xt || left!.xb !== side.xb)) {
        band.push(left!.xt, side.xt, left!.xb, side.xb);
        corners[k]!.push(left!.xt, side.xt);
        corners[k + 1]!.push(left!.xb, side.xb);
      }
    }
    spans.push(band);
    total += band.length / 2;
  }
  if (total > 2 * maxTriangles) return undefined;
  for (const line of corners) line.sort((p, q) => p - q);
  const out: number[] = [],
    topRow: number[] = [],
    bottomRow: number[] = [];
  const row = (line: readonly number[], from: number, to: number, into: number[]): void => {
    into.length = 0;
    into.push(from);
    for (const x of line) if (x > from && x < to && x !== into[into.length - 1]) into.push(x);
    if (to !== from) into.push(to);
  };
  for (let k = 0; k < bands; k++) {
    const band = spans[k]!,
      top = ys[k]!,
      bottom = ys[k + 1]!;
    for (let s = 0; s < band.length; s += 4) {
      row(corners[k]!, band[s]!, band[s + 1]!, topRow);
      row(corners[k + 1]!, band[s + 2]!, band[s + 3]!, bottomRow);
      // The two rows are joined like a zip, always from the row whose next corner comes first.
      for (let i = 0, j = 0; i + 1 < topRow.length || j + 1 < bottomRow.length; ) {
        if (i + 1 < topRow.length && (j + 1 === bottomRow.length || topRow[i + 1]! <= bottomRow[j + 1]!)) {
          out.push(topRow[i]!, top, topRow[i + 1]!, top, bottomRow[j]!, bottom);
          i++;
        } else {
          out.push(topRow[i]!, top, bottomRow[j + 1]!, bottom, bottomRow[j]!, bottom);
          j++;
        }
      }
      if (out.length > 6 * maxTriangles) return undefined;
    }
  }
  return out;
}

/** How many sides a circle is drawn with, none of them farther from it than `near`. */
export function circleSides(radius: number, near: number): number {
  if (!(radius > near)) return 8;
  // A multiple of four, so that a whole circle has a corner at each of its four extremes.
  return Math.max(8, Math.min(128, 4 * Math.ceil(Math.PI / Math.acos(1 - near / radius) / 4)));
}

/** A convex piece of a fill: x, y of its corners in order, and for the side after each corner whether it lies on the fill's edge. */
export interface FillPiece {
  readonly points: readonly number[];
  readonly edges: readonly boolean[];
}
/**
 * Triangles as x, y of each corner, and for each the sides of it that lie on the fill's edge: 1 for the side after its
 * first corner, 2 for the one after its second and 4 for the last.
 */
export interface CutFill {
  readonly triangles: number[];
  readonly boundary: number[];
}
/** A corner in the node's units and in the gradient's own, with its place along the gradient: 0 at the start, 1 at the end. */
interface Corner {
  readonly x: number;
  readonly y: number;
  readonly u: number;
  readonly v: number;
  readonly t: number;
}
interface Piece {
  readonly corners: Corner[];
  readonly edges: boolean[];
}

const CHANNELS = [16, 8, 0] as const;
/** A corner this near a cut, in the gradient's own units, lies on it. */
const ON_CUT = 1e-9;

/** The node's units to one of the gradient's: how long a linear gradient is, or the longest radius of a radial one. */
function lengthOf({ radial, a, b, c, d }: ShapeGradient): number {
  if (!radial) return 1 / Math.hypot(a, c);
  const squares = a * a + b * b + c * c + d * d,
    det = a * d - b * c;
  return Math.sqrt((squares + Math.sqrt(Math.max(0, squares * squares - 4 * det * det))) / 2) / Math.abs(det);
}
/** How far, in parts of 255, the colour inside a triangle may be from the gradient, once for each kind of cut. */
const TOLERANCE = 2;
/**
 * Where along a gradient a fill needs corners: at each stop, and between two stops wherever light mixed evenly from one
 * corner to the next would stray from the colour there. None come within half a unit of each other.
 */
function levelsOf(stops: readonly GradientStop[], length: number, coarse: number): number[] {
  const levels = [stops[0]!.offset];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1]!,
      to = stops[i]!,
      span = to.offset - from.offset;
    const strays = (f0: number, f1: number): boolean =>
      CHANNELS.some(shift => {
        const first = (from.color >> shift) & 255,
          change = ((to.color >> shift) & 255) - first,
          low = toLinear(first + change * f0),
          high = toLinear(first + change * f1);
        // Mixed light is never darker than the mixed colour, so it can stray one way only.
        return [0.25, 0.5, 0.75].some(
          f => low + (high - low) * f > toLinear(first + change * (f0 + (f1 - f0) * f) + TOLERANCE * coarse)
        );
      });
    const halve = (f0: number, f1: number): void => {
      if ((f1 - f0) * span * length < coarse / 2 || !strays(f0, f1)) return;
      const middle = (f0 + f1) / 2;
      halve(f0, middle);
      levels.push(from.offset + span * middle);
      halve(middle, f1);
    };
    halve(0, 1);
    levels.push(to.offset);
  }
  return levels;
}
/**
 * How many rays from the centre a radial gradient is cut along. A ring's side has the colour of its ends all along it,
 * though its middle is nearer the centre: by so little that the colour strays no more than the tolerance, or by an
 * eighth of a unit where the colour changes faster than that.
 */
function raysOf(stops: readonly GradientStop[], length: number, coarse: number): number {
  let rays = 8;
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1]!,
      to = stops[i]!,
      change = Math.max(
        255 * Math.abs(to.alpha - from.alpha),
        ...CHANNELS.map(shift => Math.abs(((to.color >> shift) & 255) - ((from.color >> shift) & 255)))
      );
    if (change === 0) continue;
    // A faint glow would do with fewer than 32, but its steps of one part in 255 are wide enough to show the corners.
    rays = Math.max(
      rays,
      Math.min(
        circleSides(to.offset * length, coarse / 8),
        Math.max(32, circleSides(to.offset, (TOLERANCE * coarse * (to.offset - from.offset)) / change))
      )
    );
  }
  return rays;
}
/** A piece as triangles that share its first corner. */
function fan({ corners, edges }: Piece): Piece[] {
  const last = corners.length - 1,
    out: Piece[] = [];
  for (let i = 1; i < last; i++)
    out.push({
      corners: [corners[0]!, corners[i]!, corners[i + 1]!],
      edges: [i === 1 && edges[0]!, edges[i]!, i + 1 === last && edges[last]!]
    });
  return out;
}
/**
 * Puts the part of a piece below a cut in one list and the part above it in another. `height` says how far a corner is
 * above the cut, and `crossing` gives the corner where a side that begins on one side of it and ends on the other meets it.
 */
function divide(
  piece: Piece,
  height: (corner: Corner) => number,
  crossing: (from: Corner, to: Corner) => Corner,
  below: Piece[],
  above: Piece[]
): void {
  const { corners, edges } = piece,
    count = corners.length,
    ways = corners.map(corner => {
      const far = height(corner);
      return far > ON_CUT ? 1 : far < -ON_CUT ? -1 : 0;
    });
  if (!ways.includes(1)) {
    below.push(piece);
    return;
  }
  if (!ways.includes(-1)) {
    above.push(piece);
    return;
  }
  let meets = 0;
  for (let i = 0; i < count; i++) if (ways[i] === 0 || ways[i]! * ways[(i + 1) % count]! < 0) meets++;
  // A circle may meet a piece's outline more than twice and leave more than two parts. A triangle's it meets twice at most.
  if (meets > 2) {
    for (const triangle of fan(piece)) divide(triangle, height, crossing, below, above);
    return;
  }
  const under: Piece = { corners: [], edges: [] },
    over: Piece = { corners: [], edges: [] },
    parts = [
      [under, -1],
      [over, 1]
    ] as const;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count,
      from = corners[i]!,
      way = ways[i]!,
      next = ways[j]!,
      met = way * next < 0 ? crossing(from, corners[j]!) : undefined;
    for (const [part, own] of parts) {
      if (way === own || way === 0) {
        part.corners.push(from);
        part.edges.push(edges[i]! && (way === own || next === own));
      }
      // From the cut on, a part follows the piece's side if that leads into it, and the cut if not.
      if (met !== undefined) {
        part.corners.push(met);
        part.edges.push(edges[i]! && next === own);
      }
    }
  }
  below.push(under);
  above.push(over);
}
/**
 * Cuts the convex pieces of a fill into triangles whose corners have the gradient's colour and give it between them.
 * The cuts lie where the gradient has one colour: they are lines across a linear gradient, and rings about the centre of
 * a radial one with a corner on each of its rays. So their number follows from the colours, wherever the gradient lies in
 * the shape and however small it is there. Pieces that share a side cut it at the same points, and no seam opens between
 * them. A fill that would take more triangles than it may is cut more coarsely.
 */
export function cutForGradient(pieces: readonly FillPiece[], gradient: ShapeGradient, maxTriangles: number): CutFill {
  const { radial, a, b, c, d, tx, ty, stops } = gradient,
    length = lengthOf(gradient);
  const corner = (x: number, y: number): Corner => {
    const u = a * x + c * y + tx,
      v = radial ? b * x + d * y + ty : 0;
    return { x, y, u, v, t: radial ? Math.hypot(u, v) : u };
  };
  const between = (p: Corner, q: Corner, f: number): Corner => corner(p.x + (q.x - p.x) * f, p.y + (q.y - p.y) * f);
  const whole = pieces.map(({ points, edges }): Piece => {
    const corners: Corner[] = [];
    for (let i = 0; i < points.length; i += 2) corners.push(corner(points[i]!, points[i + 1]!));
    return { corners, edges: edges.slice() };
  });
  const cut = (coarse: number): Piece[] | undefined => {
    let rest = whole;
    const rays = radial ? raysOf(stops, length, coarse) : 0;
    // Two rays that lie opposite are one line through the centre.
    for (let j = 0; 2 * j < rays; j++) {
      const angle = (2 * Math.PI * j) / rays,
        cos = Math.cos(angle),
        sin = Math.sin(angle),
        height = (p: Corner): number => cos * p.v - sin * p.u,
        parts: Piece[] = [];
      // A side is always measured from the same end, so that the two pieces it is shared by get the same corner.
      const crossing = (p: Corner, q: Corner): Corner => {
        const [from, to] = p.x < q.x || (p.x === q.x && p.y < q.y) ? [p, q] : [q, p];
        return between(from, to, height(from) / (height(from) - height(to)));
      };
      for (const piece of rest) divide(piece, height, crossing, parts, parts);
      if (parts.length > maxTriangles) return undefined;
      rest = parts;
    }
    const done: Piece[] = [];
    for (const level of levelsOf(stops, length, coarse)) {
      const outside: Piece[] = [];
      const crossing = (p: Corner, q: Corner): Corner => {
        const [from, to] = p.t < q.t ? [p, q] : [q, p];
        if (!radial) return between(from, to, (level - from.t) / (to.t - from.t));
        // Where |from + f (to - from)| is the level, going out.
        const du = to.u - from.u,
          dv = to.v - from.v,
          square = du * du + dv * dv,
          along = from.u * du + from.v * dv,
          short = (level - from.t) * (level + from.t),
          root = Math.sqrt(along * along + square * short);
        return between(from, to, along > 0 ? short / (along + root) : (root - along) / square);
      };
      for (const piece of rest) divide(piece, p => p.t - level, crossing, done, outside);
      if (done.length + outside.length > maxTriangles) return undefined;
      rest = outside;
    }
    const triangles = [...done, ...rest].flatMap(fan);
    return triangles.length > maxTriangles ? undefined : triangles;
  };
  let triangles: Piece[] | undefined;
  for (let coarse = 1; triangles === undefined && coarse < 256; coarse *= 2) triangles = cut(coarse);
  const out: CutFill = { triangles: [], boundary: [] };
  for (const { corners, edges } of triangles ?? whole.flatMap(fan)) {
    for (const { x, y } of corners) out.triangles.push(x, y);
    out.boundary.push((edges[0] ? 1 : 0) | (edges[1] ? 2 : 0) | (edges[2] ? 4 : 0));
  }
  return out;
}
