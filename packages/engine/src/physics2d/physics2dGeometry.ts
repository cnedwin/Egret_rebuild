// SPDX-License-Identifier: Apache-2.0
// The geometry of shapes in the world: their boxes, whether two meet and how deep, and where a ray meets one.
import type { PhysicsShape, PhysicsVector } from './physics2dTypes.js';

export interface Placed {
  readonly kind: 'circle' | 'polygon';
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly points: Float64Array;
}
export interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
/** How two shapes meet: the normal from the first to the second, and how far they reach into each other. */
export interface Meeting {
  readonly nx: number;
  readonly ny: number;
  readonly depth: number;
}

/** A shape in the world, at a place and a turn: a circle, or the corners of a convex polygon. */
export function place(shape: PhysicsShape, x: number, y: number, degrees: number): Placed {
  if (shape.kind === 'circle') return { kind: 'circle', x, y, radius: shape.radius, points: new Float64Array(0) };
  const local =
    shape.kind === 'box'
      ? [
          { x: -shape.width / 2, y: -shape.height / 2 },
          { x: shape.width / 2, y: -shape.height / 2 },
          { x: shape.width / 2, y: shape.height / 2 },
          { x: -shape.width / 2, y: shape.height / 2 }
        ]
      : shape.points;
  const a = (degrees * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a),
    points = new Float64Array(local.length * 2);
  local.forEach((p, i) => {
    points[i * 2] = x + p.x * cos - p.y * sin;
    points[i * 2 + 1] = y + p.x * sin + p.y * cos;
  });
  return { kind: 'polygon', x, y, radius: 0, points };
}
export function boxOf(shape: Placed): Box {
  if (shape.kind === 'circle')
    return {
      minX: shape.x - shape.radius,
      minY: shape.y - shape.radius,
      maxX: shape.x + shape.radius,
      maxY: shape.y + shape.radius
    };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < shape.points.length; i += 2) {
    const px = shape.points[i]!,
      py = shape.points[i + 1]!;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  return { minX, minY, maxX, maxY };
}
export const boxesMeet = (a: Box, b: Box): boolean =>
  a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
/** The area of a shape, for the mass of a body. */
export function areaOf(shape: PhysicsShape): number {
  if (shape.kind === 'circle') return Math.PI * shape.radius * shape.radius;
  if (shape.kind === 'box') return shape.width * shape.height;
  let twice = 0;
  for (let i = 0; i < shape.points.length; i++) {
    const p = shape.points[i]!,
      q = shape.points[(i + 1) % shape.points.length]!;
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice) / 2;
}
/** Whether points make a convex polygon of some area, in either turning. */
export function convex(points: readonly PhysicsVector[]): boolean {
  if (points.length < 3 || points.length > 64) return false;
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!,
      c = points[(i + 2) % points.length]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return sign !== 0;
}
function project(shape: Placed, ax: number, ay: number): [number, number] {
  if (shape.kind === 'circle') {
    const c = shape.x * ax + shape.y * ay;
    return [c - shape.radius, c + shape.radius];
  }
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < shape.points.length; i += 2) {
    const d = shape.points[i]! * ax + shape.points[i + 1]! * ay;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}
/** The axes that can part two shapes: the normals of the edges, and for a circle the way to the nearest corner. */
function axes(shape: Placed, other: Placed, into: number[]): void {
  if (shape.kind === 'polygon') {
    const n = shape.points.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        ex = shape.points[j * 2]! - shape.points[i * 2]!,
        ey = shape.points[j * 2 + 1]! - shape.points[i * 2 + 1]!,
        length = Math.hypot(ex, ey);
      if (length > 0) into.push(ey / length, -ex / length);
    }
  } else if (other.kind === 'polygon') {
    let best = Infinity,
      bx = 0,
      by = 0;
    for (let i = 0; i < other.points.length; i += 2) {
      const dx = other.points[i]! - shape.x,
        dy = other.points[i + 1]! - shape.y,
        d = dx * dx + dy * dy;
      if (d < best) {
        best = d;
        bx = dx;
        by = dy;
      }
    }
    const length = Math.hypot(bx, by);
    if (length > 0) into.push(bx / length, by / length);
  }
}
/** Whether two shapes meet, by separating axes; when they do, the shortest way out of each other. */
export function meet(a: Placed, b: Placed): Meeting | undefined {
  if (a.kind === 'circle' && b.kind === 'circle') {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      distance = Math.hypot(dx, dy),
      reach = a.radius + b.radius;
    if (distance > reach) return undefined;
    return distance === 0
      ? { nx: 0, ny: 1, depth: reach }
      : { nx: dx / distance, ny: dy / distance, depth: reach - distance };
  }
  const list: number[] = [];
  axes(a, b, list);
  axes(b, a, list);
  let depth = Infinity,
    nx = 0,
    ny = 0;
  for (let i = 0; i < list.length; i += 2) {
    const ax = list[i]!,
      ay = list[i + 1]!,
      [a0, a1] = project(a, ax, ay),
      [b0, b1] = project(b, ax, ay);
    const overlap = Math.min(a1, b1) - Math.max(a0, b0);
    if (overlap < 0) return undefined;
    if (overlap < depth) {
      depth = overlap;
      nx = ax;
      ny = ay;
    }
  }
  // The normal points from the first to the second.
  const [ax, ay] = centre(a),
    [bx, by] = centre(b);
  if ((bx - ax) * nx + (by - ay) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { nx: nx + 0, ny: ny + 0, depth };
}
/** An edge of a polygon from (x1, y1) to (x2, y2), and the corner of it furthest along the way it was chosen for. */
interface Edge {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly fx: number;
  readonly fy: number;
}
/** The edge of a polygon that faces a direction most squarely: of the two edges at its furthest corner, the one more across it. */
function facing(shape: Placed, dx: number, dy: number): Edge {
  const n = shape.points.length / 2;
  let best = 0,
    far = -Infinity;
  for (let i = 0; i < n; i++) {
    const d = shape.points[i * 2]! * dx + shape.points[i * 2 + 1]! * dy;
    if (d > far) {
      far = d;
      best = i;
    }
  }
  const p = (best + n - 1) % n,
    q = (best + 1) % n;
  const vx = shape.points[best * 2]!,
    vy = shape.points[best * 2 + 1]!,
    px = shape.points[p * 2]!,
    py = shape.points[p * 2 + 1]!,
    qx = shape.points[q * 2]!,
    qy = shape.points[q * 2 + 1]!;
  const before = Math.abs((vx - px) * dx + (vy - py) * dy) / (Math.hypot(vx - px, vy - py) || 1),
    after = Math.abs((qx - vx) * dx + (qy - vy) * dy) / (Math.hypot(qx - vx, qy - vy) || 1);
  return after <= before
    ? { x1: vx, y1: vy, x2: qx, y2: qy, fx: vx, fy: vy }
    : { x1: px, y1: py, x2: vx, y2: vy, fx: vx, fy: vy };
}
/** The part of a segment, as four numbers, where `ux * x + uy * y >= offset`. */
function clipSegment(segment: readonly number[], ux: number, uy: number, offset: number): number[] {
  const out: number[] = [],
    d1 = segment[0]! * ux + segment[1]! * uy - offset,
    d2 = segment[2]! * ux + segment[3]! * uy - offset;
  if (d1 >= 0) out.push(segment[0]!, segment[1]!);
  if (d2 >= 0) out.push(segment[2]!, segment[3]!);
  if (d1 * d2 < 0) {
    const t = d1 / (d1 - d2);
    out.push(segment[0]! + (segment[2]! - segment[0]!) * t, segment[1]! + (segment[3]! - segment[1]!) * t);
  }
  return out;
}
/**
 * Where two polygons touch: the edge of one that faces the normal most squarely is the reference, the facing edge of
 * the other is cut to its length, and each end of that inside the reference shape is a point, moved halfway back to
 * the reference edge. Empty when the cut leaves nothing, for the caller's single deepest point.
 */
function polygonContact(a: Placed, b: Placed, nx: number, ny: number): number[] {
  const first = facing(a, nx, ny),
    second = facing(b, -nx, -ny);
  const across = (edge: Edge): number =>
    Math.abs((edge.x2 - edge.x1) * nx + (edge.y2 - edge.y1) * ny) /
    (Math.hypot(edge.x2 - edge.x1, edge.y2 - edge.y1) || 1);
  const flip = across(second) < across(first),
    reference = flip ? second : first,
    incident = flip ? first : second;
  const length = Math.hypot(reference.x2 - reference.x1, reference.y2 - reference.y1);
  if (length === 0) return [];
  const ux = (reference.x2 - reference.x1) / length,
    uy = (reference.y2 - reference.y1) / length;
  let segment = clipSegment(
    [incident.x1, incident.y1, incident.x2, incident.y2],
    ux,
    uy,
    ux * reference.x1 + uy * reference.y1
  );
  if (segment.length < 4) return [];
  segment = clipSegment(segment, -ux, -uy, -(ux * reference.x2 + uy * reference.y2));
  if (segment.length < 4) return [];
  // The reference edge's normal, out of its own shape toward the other.
  let mx = uy,
    my = -ux;
  if ((mx * nx + my * ny) * (flip ? -1 : 1) < 0) {
    mx = -mx;
    my = -my;
  }
  const face = mx * reference.x1 + my * reference.y1,
    out: number[] = [];
  for (let i = 0; i < segment.length; i += 2) {
    const px = segment[i]!,
      py = segment[i + 1]!,
      depth = face - (mx * px + my * py);
    if (depth >= 0) out.push(px + (mx * depth) / 2, py + (my * depth) / 2);
  }
  return out;
}
/**
 * Where two shapes that meet touch, in the world, as x, y pairs: one point, or two where an edge lies along an edge.
 * Each is halfway through the overlap along the normal from the first to the second.
 */
export function contactPoints(a: Placed, b: Placed, meeting: Meeting): number[] {
  const { nx, ny, depth } = meeting;
  if (a.kind === 'circle') {
    const reach = a.radius - depth / 2;
    return [a.x + nx * reach, a.y + ny * reach];
  }
  if (b.kind === 'circle') {
    const reach = b.radius - depth / 2;
    return [b.x - nx * reach, b.y - ny * reach];
  }
  const points = polygonContact(a, b, nx, ny);
  if (points.length > 0) return points;
  // The corner of the second that reaches deepest into the first, halfway back out.
  const deepest = facing(b, -nx, -ny);
  return [deepest.fx + (nx * depth) / 2, deepest.fy + (ny * depth) / 2];
}
/** For a point inside a shape: the shortest way out of it, as a unit direction, and how far that is. */
export function exitOf(shape: Placed, x: number, y: number): Meeting {
  if (shape.kind === 'circle') {
    const dx = x - shape.x,
      dy = y - shape.y,
      distance = Math.hypot(dx, dy);
    // From the centre every way is as short; down is chosen, as for two circles at one place.
    if (distance === 0) return { nx: 0, ny: 1, depth: shape.radius };
    return { nx: dx / distance + 0, ny: dy / distance + 0, depth: Math.max(0, shape.radius - distance) };
  }
  const n = shape.points.length / 2,
    [cx, cy] = centre(shape);
  let best = Infinity,
    bx = 0,
    by = 1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      px = shape.points[i * 2]!,
      py = shape.points[i * 2 + 1]!,
      ex = shape.points[j * 2]! - px,
      ey = shape.points[j * 2 + 1]! - py,
      length = Math.hypot(ex, ey);
    if (length === 0) continue;
    let ox = ey / length,
      oy = -ex / length;
    // The outward normal of the edge, away from the middle of the polygon.
    if ((px - cx) * ox + (py - cy) * oy < 0) {
      ox = -ox;
      oy = -oy;
    }
    const distance = (px - x) * ox + (py - y) * oy;
    if (distance < best) {
      best = distance;
      bx = ox;
      by = oy;
    }
  }
  return { nx: bx + 0, ny: by + 0, depth: Math.max(0, best) };
}
function centre(shape: Placed): [number, number] {
  if (shape.kind === 'circle') return [shape.x, shape.y];
  let x = 0,
    y = 0;
  const n = shape.points.length / 2;
  for (let i = 0; i < shape.points.length; i += 2) {
    x += shape.points[i]!;
    y += shape.points[i + 1]!;
  }
  return [x / n, y / n];
}
/** Whether a point is inside a shape, its edge included. */
export function holds(shape: Placed, x: number, y: number): boolean {
  if (shape.kind === 'circle') return Math.hypot(x - shape.x, y - shape.y) <= shape.radius;
  const n = shape.points.length / 2;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      ax = shape.points[i * 2]!,
      ay = shape.points[i * 2 + 1]!,
      cross = (shape.points[j * 2]! - ax) * (y - ay) - (shape.points[j * 2 + 1]! - ay) * (x - ax);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}
/** Where a segment from (x0, y0) by (dx, dy) first meets a shape it starts outside of: the fraction along it and the normal there. */
export function cast(
  shape: Placed,
  x0: number,
  y0: number,
  dx: number,
  dy: number
): { readonly t: number; readonly nx: number; readonly ny: number } | undefined {
  if (shape.kind === 'circle') {
    const fx = x0 - shape.x,
      fy = y0 - shape.y,
      a = dx * dx + dy * dy,
      b = 2 * (fx * dx + fy * dy),
      c = fx * fx + fy * fy - shape.radius * shape.radius;
    if (a === 0 || c < 0) return undefined;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return undefined;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t < 0 || t > 1) return undefined;
    const hx = x0 + dx * t - shape.x,
      hy = y0 + dy * t - shape.y,
      length = Math.hypot(hx, hy) || 1;
    return { t, nx: hx / length, ny: hy / length };
  }
  // Clipping the segment by each edge of the convex polygon: where it enters last is where it meets it.
  const n = shape.points.length / 2,
    [cx, cy] = centre(shape);
  let enter = 0,
    leave = 1,
    nx = 0,
    ny = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      px = shape.points[i * 2]!,
      py = shape.points[i * 2 + 1]!,
      ex = shape.points[j * 2]! - px,
      ey = shape.points[j * 2 + 1]! - py;
    let ox = ey,
      oy = -ex;
    // The outward normal of the edge, away from the middle of the polygon.
    if ((px - cx) * ox + (py - cy) * oy < 0) {
      ox = -ox;
      oy = -oy;
    }
    const length = Math.hypot(ox, oy);
    if (length === 0) continue;
    ox /= length;
    oy /= length;
    const numerator = (px - x0) * ox + (py - y0) * oy,
      denominator = dx * ox + dy * oy;
    if (denominator === 0) {
      if (numerator < 0) return undefined;
      continue;
    }
    const t = numerator / denominator;
    if (denominator < 0) {
      if (t > enter) {
        enter = t;
        nx = ox;
        ny = oy;
      }
    } else if (t < leave) leave = t;
    if (enter > leave) return undefined;
  }
  // A segment that starts inside does not meet the shape from outside.
  if (nx === 0 && ny === 0) return undefined;
  // No negative zero in what is told.
  return { t: enter, nx: nx + 0, ny: ny + 0 };
}
