// SPDX-License-Identifier: Apache-2.0
// Which parts of a model are too thin for the grid its mesh is made on. The grid knows the model at its corners only: a
// whisker that passes between them is not there, one that meets some of them comes out as a string of beads, and
// nothing says so. The parts are found from the field itself: near every corner by the surface, how thick is the model
// just there, and does the cell in the middle of it have a corner inside?
//
// Every edge and every tip is thin where it ends, and losing the last cell of a cone is what a grid does. What is
// reported is a stretch the model visibly lacks: longer than a few cells and than a small share of the model, or a
// part of its own that nothing else holds.
import { Geometry3D } from './Geometry3D.js';
import { invalid, len3, resolutionOf, sampleSdf, sdfSourceOf, SdfShape3D, type SdfMeshOptions3D } from './Sdf3D.js';

/** A part of a model its mesh loses or breaks up, since it is thinner than the cells of the grid. */
export interface SdfThinPart3D {
  /** A place inside the part, in the model's coordinates. */
  readonly at: readonly [number, number, number];
  /** How thick the model is there; a fiftieth of a cell for one thinner than that. */
  readonly thickness: number;
  /** How large the stretch is that the mesh lacks, from end to end. */
  readonly length: number;
  /**
   * The `resolution` that holds this part. Above 192 no mesh does: make the part thicker, or a mesh of its own. A leaf
   * or a strap that runs out into a sharp rim may need more to keep the rim: look again with this one.
   */
  readonly resolution: number;
}

/** What `checkSdfGeometry3D` found. */
export interface SdfGeometryReport3D {
  /** The resolution the model was looked at with, and the size of its cells in the model's units. */
  readonly resolution: number;
  readonly cell: number;
  /** The resolution that holds every part; the one looked at when nothing is lost. It may be above the 192 allowed. */
  readonly enough: number;
  /** The parts lost or broken up, the longest first; empty when the mesh holds the whole model. At most 32. */
  readonly thin: readonly SdfThinPart3D[];
}

/**
 * Cells a part must be thick to be held wherever it lies: a rod along the grid can keep the square root of two away
 * from every corner, and needs a little more to be more than a string of points.
 */
const HELD = 1.5;
/** How near to the surface a sample is taken, and the least thickness told apart, in cells. */
const FINEST = 0.02;
/** The least stretch worth saying: this many cells, and this share of the model's longest side. */
const LEAST_CELLS = 3,
  LEAST_SHARE = 0.04;
const MOST_PARTS = 32;

/**
 * Says which parts of a shape a mesh made with these options would lose or break up because they are thinner than a
 * cell of its grid, how thick they are and which `resolution` would hold them. Give it the shape and the options of
 * `createSdfGeometry3D`, of which only `resolution` counts; it usually takes less time than making the mesh.
 *
 *     const { thin, enough } = checkSdfGeometry3D(cat, { resolution: 64 });
 *
 * It takes a finished geometry too, and looks at the shape it was made from with the resolution it was made with; it
 * answers undefined for one that did not come from `createSdfGeometry3D`.
 */
export function checkSdfGeometry3D(shape: SdfShape3D, options?: SdfMeshOptions3D): SdfGeometryReport3D;
export function checkSdfGeometry3D(geometry: Geometry3D): SdfGeometryReport3D | undefined;
export function checkSdfGeometry3D(
  model: SdfShape3D | Geometry3D,
  options: SdfMeshOptions3D = {}
): SdfGeometryReport3D | undefined {
  if (model instanceof Geometry3D) {
    const source = sdfSourceOf(model);
    return source === undefined ? undefined : look(source.shape, source.resolution);
  }
  if (!(model instanceof SdfShape3D)) throw invalid('sdf shape');
  if (options === null || typeof options !== 'object') throw invalid('sdf mesh options');
  return look(model, resolutionOf(options));
}

function look(shape: SdfShape3D, resolution: number): SdfGeometryReport3D {
  const { field, ox, oy, oz, cell, size, nx, ny, nz } = sampleSdf(shape, resolution);
  const sx = nx + 1,
    sxy = sx * (ny + 1);

  // A sample for each corner by the surface where the model is thin: the point of the surface next to the corner, how
  // thick the model is under it, the middle of that thickness, and a corner that holds it: one inside the model, of the
  // cell the middle lies in, or -1 where the grid misses it.
  const points: number[] = [],
    middles: number[] = [],
    thickness: number[] = [],
    held: number[] = [],
    corners: number[] = [];
  const cellCorners = [0, 1, sx, sx + 1, sxy, sxy + 1, sxy + sx, sxy + sx + 1];
  const insideOf = (cellAt: number): number => {
    for (const step of cellCorners) if (field[cellAt + step]! < 0) return cellAt + step;
    return -1;
  };
  const THICK = -2;
  const sampleAt = new Int32Array(field.length).fill(-1);
  const g: [number, number, number] = [0, 0, 0];
  const gradient = (x: number, y: number, z: number): boolean => {
    // Four questions at the corners of a tetrahedron instead of six along the axes.
    const e = cell * 0.02,
      a = shape.distance(x + e, y - e, z - e),
      b = shape.distance(x - e, y - e, z + e),
      c = shape.distance(x - e, y + e, z - e),
      d = shape.distance(x + e, y + e, z + e);
    g[0] = a - b - c + d;
    g[1] = c + d - a - b;
    g[2] = b + d - a - c;
    const l = len3(g[0], g[1], g[2]);
    if (!(l > 0)) return false;
    g[0] /= l;
    g[1] /= l;
    g[2] /= l;
    return true;
  };
  for (let k = 1; k < nz; k++)
    for (let j = 1; j < ny; j++)
      for (let i = 1; i < nx; i++) {
        const o = i + j * sx + k * sxy,
          d = field[o]!;
        // No point of the surface is further than half a cell's diagonal from the nearest corner.
        if (Math.abs(d) > cell * 0.9) continue;
        const x = ox + i * cell,
          y = oy + j * cell,
          z = oz + k * cell;
        // Most of a model is thick, which one question answers: how deep is it a little way under the surface? The
        // way down is read off the grid, and a wrong one near a thin part only leaves the question to be put properly.
        const gx = field[o + 1]! - field[o - 1]!,
          gy = field[o + sx]! - field[o - sx]!,
          gz = field[o + sxy]! - field[o - sxy]!,
          gl = len3(gx, gy, gz);
        if (gl > 0) {
          const down = (d + (cell * HELD) / 2) / gl;
          if (shape.distance(x - gx * down, y - gy * down, z - gz * down) <= -cell * HELD * 0.45) {
            sampleAt[o] = THICK;
            continue;
          }
        }
        // Onto the surface, then through the model to the other side.
        let px = x,
          py = y,
          pz = z,
          left = d,
          found = false;
        for (let step = 0; step < 5; step++) {
          if (!gradient(px, py, pz)) break;
          px -= g[0] * left;
          py -= g[1] * left;
          pz -= g[2] * left;
          left = shape.distance(px, py, pz);
          if (Math.abs(left) <= cell * FINEST) {
            found = true;
            break;
          }
        }
        if (!found) continue;
        let deep = 0,
          before = 0,
          through = -1;
        for (let t = cell * FINEST; deep < cell * HELD; ) {
          const at = shape.distance(px - g[0] * t, py - g[1] * t, pz - g[2] * t);
          // Two solids that touch have a distance of 0 between them and nothing to see: only a gap ends the model.
          if (at > cell * 1e-3) {
            // Between the last place inside and this one, and never nearer to this one than the distance here says.
            through = Math.max(deep, cell * FINEST, Math.min(deep + ((t - deep) * before) / (before - at), t - at));
            break;
          }
          deep = t;
          before = Math.min(at, 0);
          t += Math.max(-at, t / 2);
        }
        if (through < 0 || through >= cell * HELD) {
          sampleAt[o] = THICK;
          continue;
        }
        const mx = px - (g[0] * through) / 2,
          my = py - (g[1] * through) / 2,
          mz = pz - (g[2] * through) / 2;
        const ci = Math.floor((mx - ox) / cell),
          cj = Math.floor((my - oy) / cell),
          ck = Math.floor((mz - oz) / cell);
        if (ci < 0 || cj < 0 || ck < 0 || ci >= nx || cj >= ny || ck >= nz) continue;
        const c = ci + cj * sx + ck * sxy;
        sampleAt[o] = thickness.length;
        corners.push(o);
        points.push(px, py, pz);
        middles.push(mx, my, mz);
        thickness.push(through);
        held.push(insideOf(c));
      }

  const thin = thickness.length > 0 ? stretches() : [];
  const enough = thin.reduce((most, part) => Math.max(most, part.resolution), resolution);
  return Object.freeze({ resolution, cell, enough, thin: Object.freeze(thin) });

  /** Joins the thin samples into parts, follows each away from where the model is thick, and keeps what counts. */
  function stretches(): SdfThinPart3D[] {
    const count = thickness.length;
    const around: number[] = [];
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) if (i !== 0 || j !== 0 || k !== 0) around.push(i + j * sx + k * sxy);
    // Two samples are of one part when the model goes on between them: a strand lying close to a body is not of it.
    const joined = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): number => {
      const l = len3(bx - ax, by - ay, bz - az);
      if (l > cell * 2.5) return -1;
      if (l > cell * 0.5 && shape.distance((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2) > cell * 0.25) return -1;
      return l;
    };
    const links: { to: number; length: number }[][] = Array.from({ length: count }, () => []);
    const reach = new Float64Array(count).fill(Infinity);
    // A corner inside the thick model beside a sample, for those that have one.
    const root = new Int32Array(count).fill(-1);
    let front: number[] = [];
    for (let s = 0; s < count; s++) {
      const ax = points[s * 3]!,
        ay = points[s * 3 + 1]!,
        az = points[s * 3 + 2]!;
      for (const step of around) {
        const o = corners[s]! + step,
          other = sampleAt[o]!;
        if (other >= 0) {
          if (other < s) continue;
          const l = joined(ax, ay, az, points[other * 3]!, points[other * 3 + 1]!, points[other * 3 + 2]!);
          if (l < 0) continue;
          links[s]!.push({ to: other, length: l });
          links[other]!.push({ to: s, length: l });
        } else if (other === THICK && reach[s] === Infinity) {
          const gx = field[o + 1]! - field[o - 1]!,
            gy = field[o + sx]! - field[o - sx]!,
            gz = field[o + sxy]! - field[o - sxy]!,
            down = field[o]! / (len3(gx, gy, gz) || 1);
          const i = o % sx,
            j = Math.floor((o % sxy) / sx),
            k = Math.floor(o / sxy);
          const l = joined(ax, ay, az, ox + i * cell - gx * down, oy + j * cell - gy * down, oz + k * cell - gz * down);
          if (l < 0) continue;
          reach[s] = 0;
          for (const step of around) if (root[s]! < 0 && field[o + step]! < 0) root[s] = o + step;
          front.push(s);
        }
      }
    }
    while (front.length > 0) {
      const next = new Set<number>();
      for (const s of front)
        for (const { to, length } of links[s]!)
          if (reach[s]! + length < reach[to]! - 1e-12) {
            reach[to] = reach[s]! + length;
            next.add(to);
          }
      front = [...next];
    }
    // The pieces the mesh comes in: corners inside the model that share a cell are of one, since the mesh has one point
    // in every cell. A part that goes on in the model while its corners are of several pieces is a string of beads.
    const piece = new Int32Array(field.length);
    let pieces = 0;
    const pieceOf = (corner: number): number => {
      if (piece[corner] !== 0) return piece[corner]!;
      piece[corner] = ++pieces;
      const open = [corner];
      while (open.length > 0) {
        const o = open.pop()!;
        // The outermost corners of the grid lie outside the bounds, and so outside the model.
        for (const step of around)
          if (field[o + step]! < 0 && piece[o + step] === 0) {
            piece[o + step] = pieces;
            open.push(o + step);
          }
      }
      return pieces;
    };
    const parts: SdfThinPart3D[] = [];
    const seen = new Uint8Array(count);
    const least = Math.max(cell * LEAST_CELLS, size * LEAST_SHARE);
    for (let first = 0; first < count; first++) {
      if (seen[first] === 1) continue;
      const part = [first];
      seen[first] = 1;
      for (let n = 0; n < part.length; n++)
        for (const { to } of links[part[n]!]!)
          if (seen[to] === 0) {
            seen[to] = 1;
            part.push(to);
          }
      const shares = new Map<number, number>();
      for (const s of part) {
        if (held[s]! >= 0) {
          const p = pieceOf(held[s]!);
          shares.set(p, (shares.get(p) ?? 0) + 1);
        }
        if (root[s]! >= 0) pieceOf(root[s]!);
      }
      // The piece the part belongs to: that of the thick model it grows from, or else the largest.
      let whole = 0,
        most = 0;
      const ends = new Set<number>();
      for (const s of part)
        if (root[s]! >= 0) {
          ends.add(pieceOf(root[s]!));
          shares.set(pieceOf(root[s]!), Infinity);
        }
      // What holds two thick parts together, as a neck does a head, takes one of them with it when it is lost: it counts
      // when it is shorter than others have to be.
      const holds = ends.size > 1;
      for (const [p, n] of shares)
        if (n > most) {
          whole = p;
          most = n;
        }
      const gone = part.filter(s => held[s]! < 0 || pieceOf(held[s]!) !== whole);
      if (gone.length === 0) continue;
      const low = [Infinity, Infinity, Infinity],
        high = [-Infinity, -Infinity, -Infinity];
      let near = Infinity,
        away = 0;
      for (const s of gone) {
        for (let a = 0; a < 3; a++) {
          low[a] = Math.min(low[a]!, middles[s * 3 + a]!);
          high[a] = Math.max(high[a]!, middles[s * 3 + a]!);
        }
        near = Math.min(near, reach[s]!);
        away = Math.max(away, reach[s]!);
      }
      const length = len3(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!);
      // Held on one side, the stretch reaches from there to its tip; held on both, to its middle. A long sharp edge is
      // lost all along and reaches no way at all. What nothing holds, such as the glint in an eye, is reported whatever
      // its size.
      const stretch = near === Infinity ? Infinity : Math.min(length, 2 * (away - near));
      if (stretch < least && !holds) continue;
      // How thick what has to be held is. A part that comes to a point needs no end of cells, only enough of them that
      // what is still missing is no longer worth saying: it is measured half that far from its tip. The middle one of
      // the samples there counts: at the rim of a sheet the way through leads slantwise, and a leaf is thinner there.
      let there =
        near === Infinity
          ? gone
          : holds
            ? gone.filter(s => held[s]! < 0)
            : gone.filter(s => reach[s]! <= away - least / 2 && reach[s]! >= away - least);
      if (there.length === 0) there = gone;
      there.sort((a, b) => thickness[a]! - thickness[b]! || a - b);
      const s = there[there.length >> 1]!;
      parts.push(
        Object.freeze({
          at: Object.freeze([middles[s * 3]!, middles[s * 3 + 1]!, middles[s * 3 + 2]!] as const),
          thickness: thickness[s]!,
          length: Math.max(length, thickness[s]!),
          resolution: Math.max(resolution + 1, Math.ceil((size * HELD) / thickness[s]!))
        })
      );
    }
    parts.sort((a, b) => b.length - a.length);
    return parts.slice(0, MOST_PARTS);
  }
}
