// SPDX-License-Identifier: Apache-2.0
// Sample the whole centreline once. Every reach shares its end rows with the
// next, including the texel centres in the river-wide velocity and foam field.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import type { RiverObstacle3D, RiverOptions3D, RiverSample3D } from './River3D.js';

interface Row {
  x: number;
  z: number;
  dx: number;
  dz: number;
  width: number;
  depth: number;
  speed: number;
  distance: number;
}

function invalid(field: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'river ' + field);
}

function nonnegative(value: number, field: string): number {
  if (requireFinite3D(value, field) < 0 || !Number.isFinite(Math.fround(value))) invalid(field);
  return value;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Hermite tangents follow the bisector of neighbouring unit directions. The
// curve goes through each supplied station, even with irregular point spacing.
function centreline(options: RiverOptions3D): Row[] {
  const step = requirePositive3D(options.step ?? 1, 'step');
  const points = options.points;
  if (!Array.isArray(points) || points.length < 2) invalid('points');
  requireCount3D(points.length, 'points', 4096);
  const knots: Row[] = [];
  for (const p of points) {
    if (!p) invalid('point');
    const x = requireFinite3D(p.x, 'x'),
      z = requireFinite3D(p.z, 'z');
    const prev = knots.at(-1);
    const length = prev ? Math.hypot(x - prev.x, z - prev.z) : 0;
    if (prev && !(length > 0)) invalid('duplicate point');
    const dx = prev ? (x - prev.x) / length : 0,
      dz = prev ? (z - prev.z) / length : 0;
    if (prev) {
      const tx = prev.dx + dx,
        tz = prev.dz + dz,
        norm = Math.hypot(tx, tz);
      if (!(norm > 1e-6)) invalid('reversal');
      prev.dx = tx / norm;
      prev.dz = tz / norm;
    }
    knots.push({
      x,
      z,
      dx,
      dz,
      width: requirePositive3D(p.width, 'width'),
      speed: nonnegative(p.speed ?? 1, 'speed'),
      depth: nonnegative(p.depth ?? 1, 'depth'),
      distance: 0
    });
  }
  const rows: Row[] = [knots[0]!];
  for (let k = 1; k < knots.length; k++) {
    const a = knots[k - 1]!,
      b = knots[k]!;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const count = Math.max(1, Math.ceil(span / step));
    if (rows.length + count > 4096) throw new World3DError('WORLD3D_BUDGET', 'river rows');
    for (let j = 1; j <= count; j++) {
      const t = j / count,
        s = 1 - t;
      const h = t * t * (3 - 2 * t),
        pull = span * t * s;
      const x = mix(a.x, b.x, h) + pull * (s * a.dx - t * b.dx);
      const z = mix(a.z, b.z, h) + pull * (s * a.dz - t * b.dz);
      const tx = (b.x - a.x) * 6 * t * s + span * (a.dx * s * (1 - 3 * t) + b.dx * t * (3 * t - 2));
      const tz = (b.z - a.z) * 6 * t * s + span * (a.dz * s * (1 - 3 * t) + b.dz * t * (3 * t - 2));
      const length = Math.hypot(tx, tz),
        prior = rows.at(-1)!;
      if (!(length > 0)) invalid('tangent');
      rows.push({
        x,
        z,
        dx: tx / length,
        dz: tz / length,
        width: mix(a.width, b.width, t),
        depth: mix(a.depth, b.depth, t),
        speed: mix(a.speed, b.speed, t),
        distance: prior.distance + Math.hypot(x - prior.x, z - prior.z)
      });
    }
  }
  return rows;
}

interface Rock extends RiverObstacle3D {
  cx: number;
  cz: number;
}

// Touching rocks have one stream-function reference. Independent deflections
// would otherwise send a leaf through a neighbour's wall at a shared corner.
// Sorting keeps both the centroid and the products below independent of input order.
function obstaclesOf(obstacles: readonly RiverObstacle3D[]): Rock[] {
  if (!Array.isArray(obstacles)) invalid('obstacles');
  requireCount3D(obstacles.length, 'obstacles', 64);
  const rocks: Rock[] = [];
  for (let i = 0; i < obstacles.length; i++) {
    const p = obstacles[i];
    if (!p) invalid('obstacle');
    const x = requireFinite3D(p.x, 'x'),
      z = requireFinite3D(p.z, 'z');
    const radius = requirePositive3D(p.radius, 'radius');
    if (![x, z, radius].every(n => Number.isFinite(Math.fround(n))) || !Math.fround(radius)) invalid('obstacle');
    rocks.push({ x, z, radius, cx: 0, cz: 0 });
  }
  rocks.sort((a, b) => a.x - b.x || a.z - b.z || a.radius - b.radius);
  const remaining = new Set(rocks);
  for (const seed of rocks) {
    if (!remaining.delete(seed)) continue;
    const group = [seed];
    let x = 0,
      z = 0,
      total = 0;
    for (const p of group) {
      const area = p.radius * p.radius;
      x += area * p.x;
      z += area * p.z;
      total += area;
      for (const q of remaining) {
        if (Math.hypot(p.x - q.x, p.z - q.z) > p.radius + q.radius) continue;
        group.push(q);
        remaining.delete(q);
      }
    }
    for (const p of group) {
      p.cx = x / total;
      p.cz = z / total;
    }
  }
  return rocks;
}

// Idealised steady current. The radial component approaches zero at a
// circular obstruction, with faster tangential flow and a fading wake.
function field(
  out: RiverSample3D,
  x: number,
  z: number,
  row: Row,
  lateral: number,
  rocks: readonly Rock[],
  foamWidth: number
): void {
  const section = Math.max(0, 1 - lateral * lateral);
  const speed = row.depth > 0 ? row.speed * section : 0;
  let depth = row.depth * section,
    vx = row.dx * speed,
    vz = row.dz * speed;
  let open = 1,
    wall = 1;
  let foam = foamWidth > 0 ? Math.max(0, 1 - depth / foamWidth) : 0;
  for (const rock of rocks) {
    const rx = (x - rock.x) / rock.radius,
      rz = (z - rock.z) / rock.radius;
    const r2 = rx * rx + rz * rz;
    if (r2 >= 16) continue;
    if (r2 <= 1) {
      vx = vz = depth = 0;
      foam = 1;
      break;
    }
    const ahead = rx * row.dx + rz * row.dz,
      side = rx * row.dz - rz * row.dx;
    // Product rule for the velocity perpendicular to the gradient of a
    // stream function masked by the rocks. The mask and its derivative
    // join the free stream continuously at four radii.
    const free = 1 - ((16 - r2) * (16 - r2)) / (225 * r2);
    const gradient = (2 * (256 / (r2 * r2) - 1)) / (225 * rock.radius);
    const stream = speed * ((x - rock.cx) * row.dz - (z - rock.cz) * row.dx);
    vx = vx * free - open * gradient * rz * stream;
    vz = vz * free + open * gradient * rx * stream;
    open *= free;
    const clearance = Math.sqrt(r2) - 1;
    wall = Math.min(wall, 10 * clearance);
    const contact = Math.max(0, 1 - clearance / 0.7);
    const wake = (Math.max(0, ahead) * Math.max(0, 1 - side * side) * (16 - r2)) / 32;
    foam = Math.max(foam, contact, wake * Math.min(1, speed));
  }
  // Overlapping influence regions must not amplify speed without bound.
  const magnitude = Math.hypot(vx, vz);
  if (magnitude > 2 * speed) {
    vx *= (2 * speed) / magnitude;
    vz *= (2 * speed) / magnitude;
  }
  // Taper the tangential component as well within a tenth of a radius
  // of a solid wall. Preserve a true stagnation point directly upstream.
  const drag = wall * (2 - wall);
  out.vx = vx * drag;
  out.vz = vz * drag;
  out.distance = row.distance;
  out.bankDistance = (1 - Math.abs(lateral)) * row.width * 0.5;
  out.depth = depth;
  out.foam = foamWidth > 0 ? foam : 0;
}

function sampleAt(height: number): RiverSample3D {
  return { height, vx: 0, vz: 0, depth: 0, bankDistance: 0, distance: 0, foam: 0 };
}

// Test the actual Float32 triangles, rather than a nearest centreline
// approximation that could miss the outside of a bend or jump a bank.
function determinant(p: Float32Array, a: number, b: number, d: number): number {
  return (p[b]! - p[a]!) * (p[d + 2]! - p[a + 2]!) - (p[d]! - p[a]!) * (p[b + 2]! - p[a + 2]!);
}

export function riverFlow3D(options: RiverOptions3D) {
  const across = requireCount3D(options.across ?? 16, 'across', 128);
  if (!across) invalid('across');
  const height = requireFinite3D(options.height ?? 0, 'height');
  const foamWidth = nonnegative(options.water?.foamWidth ?? 0.5, 'foamWidth');
  const rocks = obstaclesOf(options.obstacles ?? []);
  const rows = centreline(options);
  const columns = across + 1,
    count = rows.length * columns;
  const positions = new Float32Array(count * 3),
    data = new Uint8Array(count * 4);
  const scale = 2 * rows.reduce((max, row) => Math.max(max, row.speed), 0);
  if (!Number.isFinite(Math.fround(scale)) || !Number.isFinite(Math.fround(height))) invalid('scale or height');
  const encode = scale > 0 ? 127 / scale : 0;
  const temp = sampleAt(height);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    for (let j = 0; j < columns; j++) {
      const vertex = i * columns + j,
        at = vertex * 3,
        lateral = (2 * j) / across - 1;
      const offset = lateral * row.width * 0.5;
      const x = (positions[at] = Math.fround(row.x + row.dz * offset));
      const z = (positions[at + 2] = Math.fround(row.z - row.dx * offset));
      positions[at + 1] = height;
      if (i && j) {
        const b = at - columns * 3,
          d = at - 3;
        if (!(determinant(positions, b - 3, b, d) > 0 && determinant(positions, at, d, b) > 0))
          invalid('folded or collapsed strip');
      }
      field(temp, x, z, row, lateral, rocks, foamWidth);
      data[vertex * 4] = Math.round(temp.vx * encode) + 128;
      data[vertex * 4 + 1] = Math.round(temp.vz * encode) + 128;
      data[vertex * 4 + 2] = Math.round(255 / (1 + temp.depth));
      data[vertex * 4 + 3] = Math.round(255 * temp.foam);
    }
  }
  // Each interval is bounded by its four bank vertices. Build the bounds
  // once; changing mesh chunk sizes never changes query results.
  const bounds = new Float32Array((rows.length - 1) * 4);
  for (let i = 0; i < rows.length - 1; i++) {
    const a = i * columns * 3,
      b = a + across * 3,
      d = b + 3,
      e = d + across * 3;
    for (const axis of [0, 2]) {
      bounds[i * 4 + axis] = Math.min(
        positions[a + axis]!,
        positions[b + axis]!,
        positions[d + axis]!,
        positions[e + axis]!
      );
      bounds[i * 4 + axis + 1] = Math.max(
        positions[a + axis]!,
        positions[b + axis]!,
        positions[d + axis]!,
        positions[e + axis]!
      );
    }
  }
  function sample(x: number, z: number, out?: RiverSample3D): RiverSample3D | undefined {
    requireFinite3D(x, 'x');
    requireFinite3D(z, 'z');
    for (let i = 0; i < rows.length - 1; i++) {
      const offset = i * 4;
      if (x < bounds[offset]! || x > bounds[offset + 1]! || z < bounds[offset + 2]! || z > bounds[offset + 3]!)
        continue;
      for (let j = 0; j < across; j++) {
        const a = (i * columns + j) * 3,
          b = a + 3,
          d = a + columns * 3,
          e = d + 3;
        for (let tri = 0; tri < 2; tri++) {
          const p = tri ? e : a,
            q = tri ? d : b,
            r = tri ? b : d;
          const dx = x - positions[p]!,
            dz = z - positions[p + 2]!,
            det = determinant(positions, p, q, r);
          const u = (dx * (positions[r + 2]! - positions[p + 2]!) - dz * (positions[r]! - positions[p]!)) / det;
          const v = (dz * (positions[q]! - positions[p]!) - dx * (positions[q + 2]! - positions[p + 2]!)) / det;
          if (u < -1e-7 || v < -1e-7 || u + v > 1.0000001) continue;
          const t = Math.min(1, Math.max(0, tri ? 1 - v : v));
          const lateral = (2 * (j + Math.min(1, Math.max(0, tri ? 1 - u : u)))) / across - 1;
          const from = rows[i]!,
            to = rows[i + 1]!;
          const tx = mix(from.dx, to.dx, t),
            tz = mix(from.dz, to.dz, t),
            len = Math.hypot(tx, tz);
          const result = out ?? sampleAt(height);
          result.height = height;
          field(
            result,
            x,
            z,
            {
              x,
              z,
              dx: tx / len,
              dz: tz / len,
              width: mix(from.width, to.width, t),
              depth: mix(from.depth, to.depth, t),
              speed: mix(from.speed, to.speed, t),
              distance: mix(from.distance, to.distance, t)
            },
            lateral,
            rocks,
            foamWidth
          );
          return result;
        }
      }
    }
    return undefined;
  }
  return { positions, data, scale, columns, rows: rows.length, height, length: rows.at(-1)!.distance, sample };
}
