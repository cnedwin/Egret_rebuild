// SPDX-License-Identifier: Apache-2.0
// A distance function of the author's own as a shape among the others: a gyroid, a shell's spiral, folds, a formula no
// ready-made shape has. Such a function is written by hand and is often a little wrong, and what is wrong with it shows
// far from the cause: one that gives no number leaves a hole, one that grows too fast loses thin parts where the mesher
// skips empty space, one whose box is too small is cut off flat. So it is tried on a grid when the shape is made, and
// what does not hold is said there, with the place and the number.
import type { ColorInput3D } from './Material3D.js';
import { invalid, linear, positive, SdfShape3D, type SdfOptions3D } from './Sdf3D.js';

/** What an author's distance function needs said about it, beside where the shape goes. */
export interface SdfFieldOptions3D extends Omit<SdfOptions3D, 'color'> {
  /** One colour, or a function of the point in the same coordinates as the distance; called on the surface only. */
  readonly color?: ColorInput3D | ((x: number, y: number, z: number) => ColorInput3D);
  /**
   * The most the function changes over one unit of length: 1, the default, for a true distance. A formula that rises
   * faster is divided by it, so that the shape blends and shades as others do. 2 for a distance with
   * `0.1 * Math.sin(10 * x)` added to it.
   */
  readonly slope?: number;
  /**
   * `true` cuts the shape off flat where it leaves its bounds, for a function that goes on for ever, as a gyroid or a
   * wavy floor does. Otherwise a shape that reaches past its bounds is refused, since a mesh would lose that part.
   */
  readonly clip?: boolean;
}

type Bounds = readonly [number, number, number, number, number, number];
type Distance = (x: number, y: number, z: number) => number;

/** Cells of the trial grid along the longest side of the bounds. */
const TRIAL = 16;
/**
 * How much steeper than declared a function may be. Approximate distances in common use overshoot by a tenth or two,
 * and the mesher, which skips a block of its grid when the middle of it is far from the surface, has room for a quarter.
 */
const STEEP = 1.25;
/** The least share of its slope a function may change by at the surface, to be blended and shaded by there. */
const SLOW = 0.1;

const place = (x: number, y: number, z: number): string =>
  '[' + [x, y, z].map(v => String(Number(v.toPrecision(4)))).join(', ') + ']';
const short = (v: number): string => String(Number(v.toPrecision(3)));

function read(f: Distance, x: number, y: number, z: number): number {
  const d = f(x, y, z);
  if (typeof d !== 'number' || !Number.isFinite(d))
    throw invalid(
      'sdf field distance: ' +
        (typeof d === 'number' ? d : d === undefined ? 'nothing' : (typeof d === 'object' ? 'an ' : 'a ') + typeof d) +
        ' at ' +
        place(x, y, z)
    );
  return d;
}

/** Tries the function over its bounds; throws what is wrong with it. Returns a point on the surface, if one was met. */
function check(f: Distance, b: Bounds, slope: number, clip: boolean): [number, number, number] | undefined {
  const size = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]),
    h = size / TRIAL;
  const cells = [0, 1, 2].map(a => Math.max(2, Math.ceil((b[a + 3]! - b[a]!) / h - 1e-9)));
  const [nx, ny, nz] = cells as [number, number, number];
  const step = cells.map((n, a) => (b[a + 3]! - b[a]!) / n);
  const at = (a: number, i: number): number => (i === cells[a] ? b[a + 3]! : b[a]! + step[a]! * i);
  const sx = nx + 1,
    sxy = sx * (ny + 1),
    values = new Float64Array(sxy * (nz + 1));
  let least = Infinity,
    past = 0,
    pastAt = '';
  for (let k = 0; k <= nz; k++)
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const x = at(0, i),
          y = at(1, j),
          z = at(2, k),
          d = read(f, x, y, z);
        values[i + j * sx + k * sxy] = d;
        least = Math.min(least, d);
        if ((i === 0 || i === nx || j === 0 || j === ny || k === 0 || k === nz) && d < past) {
          past = d;
          pastAt = place(x, y, z);
        }
      }
  // The same point asked twice: a function that rolls dice or counts its calls makes another shape at every call.
  for (let s = 0; s < 4; s++) {
    const i = Math.floor(((s + 0.5) / 4) * nx),
      j = (s * 5) % (ny + 1),
      k = (s * 7) % (nz + 1);
    if (read(f, at(0, i), at(1, j), at(2, k)) !== values[i + j * sx + k * sxy])
      throw invalid('sdf field distance: two answers for one point, ' + place(at(0, i), at(1, j), at(2, k)));
  }
  // How fast it changes, between neighbours and, more finely, where the surface crosses the grid.
  let steepest = 0,
    steepAt = '';
  const steep = (rate: number, x: number, y: number, z: number): void => {
    if (!(rate > steepest)) return;
    steepest = rate;
    steepAt = place(x, y, z);
  };
  const crossed: number[] = [];
  const strides = [1, sx, sxy];
  for (let k = 0; k <= nz; k++)
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const o = i + j * sx + k * sxy,
          index = [i, j, k];
        for (let a = 0; a < 3; a++) {
          if (index[a] === cells[a]) continue;
          const d0 = values[o]!,
            d1 = values[o + strides[a]!]!;
          steep(Math.abs(d1 - d0) / step[a]!, at(0, i), at(1, j), at(2, k));
          if (d0 < 0 !== d1 < 0) crossed.push(o * 3 + a);
        }
      }
  const rates: number[] = [];
  let surface: [number, number, number] | undefined;
  const every = Math.max(1, Math.floor(crossed.length / 200));
  for (let c = Math.floor(every / 2); c < crossed.length; c += every) {
    const a = crossed[c]! % 3,
      o = (crossed[c]! - a) / 3,
      i = o % sx,
      j = Math.floor((o % sxy) / sx),
      k = Math.floor(o / sxy);
    const p: [number, number, number] = [at(0, i), at(1, j), at(2, k)];
    let lo = p[a]!,
      hi = lo + step[a]!,
      d0 = values[o]!,
      d1 = values[o + strides[a]!]!;
    for (let s = 0; s < 32; s++) {
      p[a] = (lo + hi) / 2;
      const d = read(f, p[0], p[1], p[2]);
      if (d < 0 === d0 < 0) {
        lo = p[a]!;
        d0 = d;
      } else {
        hi = p[a]!;
        d1 = d;
      }
    }
    p[a] = lo;
    // A billionth of a cell apart by now: a function that passes through 0 is as good as 0 on both sides.
    if (Math.abs(d1 - d0) > h * slope * 1e-3)
      throw invalid(
        'sdf field distance: it jumps from ' +
          short(d0) +
          ' to ' +
          short(d1) +
          ' at ' +
          place(p[0], p[1], p[2]) +
          '; it must be the distance to the surface, which is 0 on it, not only a sign'
      );
    surface ??= [p[0], p[1], p[2]];
    const e = h / 64,
      g = [0, 0, 0];
    for (let n = 0; n < 3; n++) {
      // Kept inside the bounds: the function promises nothing beyond them.
      const mid = Math.min(Math.max(p[n]!, b[n]! + Math.min(e, step[n]!)), b[n + 3]! - Math.min(e, step[n]!));
      const q: [number, number, number] = [p[0], p[1], p[2]];
      q[n] = mid + Math.min(e, step[n]!);
      const above = read(f, q[0], q[1], q[2]);
      q[n] = mid - Math.min(e, step[n]!);
      g[n] = (above - read(f, q[0], q[1], q[2])) / (2 * Math.min(e, step[n]!));
    }
    const rate = Math.hypot(g[0]!, g[1]!, g[2]!);
    rates.push(rate);
    steep(rate, p[0], p[1], p[2]);
  }
  rates.sort((p, q) => p - q);
  const usual = rates[rates.length >> 1];
  if (steepest > slope * STEEP) {
    // Rounded up to two digits, so that the number given here passes.
    const digits = 10 ** (Math.floor(Math.log10(steepest)) - 1),
      fitting = Math.ceil(steepest / digits) * digits;
    // A polynomial can rise a thousand times faster at a corner of its bounds than at its surface. The slope that holds
    // for the corner would then be refused for the surface, and only the values near the surface matter.
    if (usual !== undefined && usual < fitting * SLOW)
      throw invalid(
        'sdf field distance: it changes by ' +
          short(steepest) +
          ' over one unit near ' +
          steepAt +
          ' and by only ' +
          short(usual) +
          ' at the surface, too uneven for one slope; stop it a little way from 0 on both sides: Math.max(-' +
          short(usual * h) +
          ', Math.min(' +
          short(usual * h) +
          ', distance))'
      );
    throw invalid(
      'sdf field distance: it changes by ' +
        short(steepest) +
        ' over one unit near ' +
        steepAt +
        ', more than its slope of ' +
        short(slope) +
        '; if the formula is right and only steep, give slope: ' +
        short(fitting)
    );
  }
  if (!clip && past < -size * slope * 0.005)
    throw invalid(
      'sdf field bounds: the shape reaches past them at ' +
        pastAt +
        ', where the distance is ' +
        short(past) +
        '; widen them, or give clip: true to cut it off there'
    );
  if (crossed.length === 0 && least / slope > (h * Math.sqrt(3)) / 2)
    throw invalid('sdf field distance: no surface inside the bounds; the nearest is ' + short(least / slope) + ' away');
  if (usual !== undefined && usual < slope * SLOW)
    throw invalid(
      'sdf field distance: at the surface it changes by only ' +
        short(usual) +
        ' over one unit for a slope of ' +
        short(slope) +
        ', too little to blend and shade by; ' +
        (slope > 1 ? 'declare a smaller slope' : 'multiply it by ' + short(slope / usual))
    );
  return surface;
}

class Field extends SdfShape3D {
  readonly #f: Distance;
  readonly #b: Bounds;
  readonly #slope: number;
  readonly #color: ((x: number, y: number, z: number) => ColorInput3D) | undefined;
  constructor(
    f: Distance,
    bounds: Bounds,
    slope: number,
    color: ((x: number, y: number, z: number) => ColorInput3D) | undefined,
    options: SdfOptions3D
  ) {
    super(options, bounds);
    this.#f = f;
    this.#b = bounds;
    this.#slope = slope;
    this.#color = color;
  }
  protected local(x: number, y: number, z: number): number {
    const b = this.#b;
    // How far outside the box, axis by axis, or how deep inside it.
    const ex = Math.max(b[0] - x, x - b[3]),
      ey = Math.max(b[1] - y, y - b[4]),
      ez = Math.max(b[2] - z, z - b[5]);
    const face = Math.max(ex, ey, ez);
    // The box closes the shape: it can neither reach past its bounds nor be open there.
    if (face <= 0) return Math.max(read(this.#f, x, y, z) / this.#slope, face);
    // Outside, the function is asked at the nearest point of the box, never beyond what it was tried on. The way there
    // and the way on from it meet at a right angle or wider, so the two sides of that triangle never overstate the
    // distance.
    const qx = Math.min(Math.max(x, b[0]), b[3]),
      qy = Math.min(Math.max(y, b[1]), b[4]),
      qz = Math.min(Math.max(z, b[2]), b[5]);
    const on = Math.max(0, read(this.#f, qx, qy, qz) / this.#slope),
      out = Math.hypot(Math.max(ex, 0), Math.max(ey, 0), Math.max(ez, 0));
    return Math.sqrt(on * on + out * out);
  }
  protected override localColor(x: number, y: number, z: number, out: Float32Array, paint: Float32Array): void {
    if (this.#color === undefined) {
      out.set(paint);
      return;
    }
    const b = this.#b;
    out.set(
      colorOf(
        this.#color,
        Math.min(Math.max(x, b[0]), b[3]),
        Math.min(Math.max(y, b[1]), b[4]),
        Math.min(Math.max(z, b[2]), b[5])
      )
    );
  }
}

function colorOf(f: (x: number, y: number, z: number) => ColorInput3D, x: number, y: number, z: number): Float32Array {
  return linear(f(x, y, z), 'sdf field color at ' + place(x, y, z));
}

/**
 * A shape from a distance function of your own: negative inside, positive outside, in units of length, over `bounds`
 * [minX, minY, minZ, maxX, maxY, maxZ] the shape must lie within. It joins, cuts, mirrors and rigs like any other. The
 * function is called for points within the bounds only, must answer the same for the same point, and is tried on a grid
 * here: one that gives no number, jumps, is far from a distance or outgrows its bounds throws and says where.
 *
 *     sdfField((x, y, z) => Math.hypot(x, z) - 0.2 - 0.05 * Math.sin(y * 8), [-0.3, -1, -0.3, 0.3, 1, 0.3], { clip: true })
 */
export function sdfField(
  distance: (x: number, y: number, z: number) => number,
  bounds: readonly [number, number, number, number, number, number],
  options: SdfFieldOptions3D = {}
): SdfShape3D {
  if (typeof distance !== 'function') throw invalid('sdf field distance: give a function of x, y and z');
  if (!Array.isArray(bounds) || bounds.length !== 6 || !bounds.every(Number.isFinite))
    throw invalid('sdf field bounds: give [minX, minY, minZ, maxX, maxY, maxZ]');
  const b = [...bounds] as unknown as Bounds;
  for (let a = 0; a < 3; a++)
    if (!(b[a + 3]! > b[a]!)) throw invalid('sdf field bounds: the largest ' + 'xyz'[a] + ' is not above the smallest');
  if (options === null || typeof options !== 'object') throw invalid('sdf field options');
  const { color, slope, clip, ...rest } = options;
  const s = slope === undefined ? 1 : positive(slope, 'sdf field slope');
  if (clip !== undefined && typeof clip !== 'boolean') throw invalid('sdf field clip');
  const surface = check(distance, b, s, clip === true);
  if (typeof color !== 'function')
    return new Field(distance, b, s, undefined, color === undefined ? rest : { ...rest, color });
  // The colour somewhere on the surface stands for the shape where a group asks whether it has one.
  const p = surface ?? [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2],
    first = colorOf(color, p[0]!, p[1]!, p[2]!);
  return new Field(distance, b, s, color, { ...rest, color: [first[0]!, first[1]!, first[2]!] });
}
