// SPDX-License-Identifier: Apache-2.0
// A round or flattened body carried along a smooth curve, its radius changing on the way: tails, horns, locks of hair,
// tentacles, branches, folds. A chain of capsules says the same thing badly: every joint shows as a knot or a notch,
// and the more joints there are the slower the model is made.
//
// The curve is cut into short straight pieces, close enough that no step between them can be seen. A round piece is a
// round cone, all that a ball covers on its way from one end to the other while it grows or shrinks, whose distance is
// exact, so a sweep joins its neighbours in a smooth union as evenly as a ball does. A flattened piece is the same with
// a flattened ball, an ellipse turned about its long axis, measured by the exact distance to an ellipse. The pieces are
// kept in a tree of enclosing balls, so a long curl costs little more to ask than a straight horn.
import { CatmullRomCurve3D } from './Curves3D.js';
import { World3DError } from './core3D.js';
import type { ColorInput3D } from './Material3D.js';
import {
  answerWithin,
  clamp01,
  invalid,
  len3,
  linear,
  mix3,
  nonNegative,
  positive,
  SdfShape3D,
  vec3,
  type SdfOptions3D
} from './Sdf3D.js';

type Vec3 = readonly [number, number, number];

/** How a sweep's cross-section and colour change along its curve. */
export interface SdfSweepOptions3D extends SdfOptions3D {
  /**
   * The section's thickness as a share of its width: 1, the default, is round; 0.3 is a flat lock of hair, an ear, a
   * leaf. One number, one a point, or [start, end].
   */
  readonly aspect?: number | readonly number[];
  /**
   * Which way the flat side looks where the curve starts; carried along the curve without twisting. Up the y axis
   * unless given, or along z for a curve that starts nearly upright. Of no effect on a round sweep.
   */
  readonly facing?: Vec3;
  /**
   * The colour along the curve, blended from point to point: one colour a point, or [start, end]. The white tip of a
   * fox's tail is `[RED, RED, RED, WHITE]`. Use this or `color`, not both.
   */
  readonly colors?: readonly ColorInput3D[];
}

const MAX_POINTS = 256;
/** The halving of the curve between two points stops here at the latest: 256 pieces, for a hairpin. */
const MAX_DEPTH = 8;
/** How many steps the length between two points is measured in. */
const WAYS = 32;

/** The numbers of an option that is one value, a value for every point, or a value at each end. */
function along(
  value: unknown,
  count: number,
  share: (i: number) => number,
  read: (v: unknown, what: string) => number,
  what: string
): Float64Array {
  const out = new Float64Array(count);
  if (!Array.isArray(value)) return out.fill(read(value, what));
  if (value.length !== count && value.length !== 2)
    throw invalid(what + ': ' + value.length + ' values for ' + count + ' points; give one, two or ' + count);
  const list = value.map((v, i) => read(v, what + ' ' + i));
  for (let i = 0; i < count; i++)
    out[i] = list.length === count ? list[i]! : list[0]! + (list[1]! - list[0]!) * share(i);
  return out;
}

/**
 * Slopes for a cubic through `y` at the places `x` that never swings past the values it joins, so a radius that falls
 * to a point does not go below nothing on its way (the monotone cubic of Fritsch and Carlson).
 */
function slopes(x: Float64Array, y: Float64Array): Float64Array {
  const n = y.length,
    out = new Float64Array(n);
  const rise = (i: number): number => (y[i + 1]! - y[i]!) / (x[i + 1]! - x[i]!);
  out[0] = rise(0);
  out[n - 1] = rise(n - 2);
  for (let i = 1; i < n - 1; i++) {
    const a = rise(i - 1),
      b = rise(i);
    if (a * b <= 0) continue;
    const wa = 2 * (x[i + 1]! - x[i]!) + (x[i]! - x[i - 1]!),
      wb = x[i + 1]! - x[i]! + 2 * (x[i]! - x[i - 1]!);
    out[i] = (wa + wb) / (wa / a + wb / b);
  }
  return out;
}

const hermite = (a: number, b: number, ma: number, mb: number, u: number): number => {
  const u2 = u * u,
    u3 = u2 * u;
  return a * (2 * u3 - 3 * u2 + 1) + ma * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + mb * (u3 - u2);
};

/**
 * The signed distance from (x, y) to the ellipse with half axes a and b along x and y. The nearest point is
 * (a a x / (s + a a), b b y / (s + b b)) where s is the largest root of a sum of two squares less one; that sum falls
 * and is convex, so Newton's steps from its left never pass the root. `a` is the longer half axis.
 */
function ellipse(x: number, y: number, a: number, b: number): number {
  const px = Math.abs(x),
    py = Math.abs(y);
  let far: number;
  if (a - b <= a * 1e-9) {
    far = Math.sqrt(px * px + py * py);
    outward = far > 0 ? px / far : 0;
    return far - a;
  }
  const a2 = a * a,
    b2 = b * b;
  if (py <= a * 1e-12) {
    // On the long axis, between the two centres of curvature, the nearest points lie to either side.
    const e = (a * px) / (a2 - b2);
    if (e >= 1) {
      outward = 1;
      return px - a;
    }
    const h = b * Math.sqrt(1 - e * e);
    far = Math.hypot(px - a * e, h);
    outward = far > 0 ? (a * e - px) / far : 0;
    return -far;
  }
  let s = Math.max(b * py - b2, a * px - a2);
  for (let step = 0; step < 40; step++) {
    const ta = (a * px) / (s + a2),
      tb = (b * py) / (s + b2),
      f = ta * ta + tb * tb - 1;
    if (f <= 1e-10) break;
    const next = s + f / (2 * ((ta * ta) / (s + a2) + (tb * tb) / (s + b2)));
    if (!(next > s)) break;
    s = next;
  }
  const dx = px / (s + a2),
    dy = py / (s + b2);
  far = Math.sqrt(dx * dx + dy * dy);
  outward = dx / far;
  return s * far;
}
/** The part along the long axis of the ellipse's normal at the nearest point `ellipse` last found. */
let outward = 0;

/** The curve cut into straight pieces: the values at each station, `width` numbers apart. */
interface Stations {
  readonly count: number;
  /** Centres, three numbers a station. */
  readonly at: Float64Array;
  /** Half the section's width and half its thickness. */
  readonly wide: Float64Array;
  readonly thick: Float64Array;
  /**
   * The section's axes at each station, square to the curve: the way the flat side looks, then the way the width
   * runs, six numbers a station; undefined when the sweep is round.
   */
  readonly axes: Float64Array | undefined;
  /** The place along the curve, counted in points: 1.5 is halfway, by length, from the second to the third. */
  readonly place: Float64Array;
}

function stationsOf(points: readonly Vec3[], radius: unknown, options: SdfSweepOptions3D | undefined): Stations {
  const n = points.length,
    curve = new CatmullRomCurve3D(points as Vec3[]);
  const pointAt = (i: number, u: number): [number, number, number] =>
    u === 0 ? [...points[i]!] : u === 1 ? [...points[i + 1]!] : curve.getPoint((i + u) / (n - 1), [0, 0, 0]);
  const apart = (a: Vec3, b: Vec3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  // How far along the curve each point lies, and what share of the way between two points a place between them is: a
  // radius or a colour then changes evenly by length, however unevenly the points are set.
  const place = new Float64Array(n),
    ways: Float64Array[] = [];
  for (let i = 0; i < n - 1; i++) {
    const way = new Float64Array(WAYS + 1);
    let from = pointAt(i, 0);
    for (let s = 1; s <= WAYS; s++) {
      const to = pointAt(i, s / WAYS);
      way[s] = way[s - 1]! + apart(from, to);
      from = to;
    }
    const length = way[WAYS]!;
    place[i + 1] = place[i]! + length;
    ways.push(way.map(l => l / length));
  }
  const shareWay = (i: number, u: number): number => {
    const s = Math.min(WAYS - 1, Math.floor(u * WAYS)),
      way = ways[i]!;
    return way[s]! + (way[s + 1]! - way[s]!) * (u * WAYS - s);
  };
  const share = (i: number): number => place[i]! / place[n - 1]!;
  const radii = along(radius, n, share, nonNegative, 'sdf sweep radius');
  if (!radii.some(r => r > 0)) throw invalid('sdf sweep radius: every one is 0');
  const aspects = along(options?.aspect ?? 1, n, share, positive, 'sdf sweep aspect');
  const flat = aspects.some(a => a !== 1);
  const radiusSlopes = slopes(place, radii),
    aspectSlopes = slopes(place, aspects);
  const largest = Math.max(...radii);

  const at: number[] = [],
    wide: number[] = [],
    thick: number[] = [],
    where: number[] = [];
  const valueAt = (values: Float64Array, rates: Float64Array, i: number, u: number): number => {
    const l = place[i + 1]! - place[i]!;
    return hermite(values[i]!, values[i + 1]!, rates[i]! * l, rates[i + 1]! * l, shareWay(i, u));
  };
  const add = (i: number, u: number, p: Vec3): void => {
    const r = Math.max(0, valueAt(radii, radiusSlopes, i, u));
    at.push(p[0], p[1], p[2]);
    wide.push(r);
    thick.push(flat ? r * valueAt(aspects, aspectSlopes, i, u) : r);
    where.push(i + shareWay(i, u));
  };
  // Halved until a piece turns by little over two degrees at its middle and neither the curve nor the radius
  // leaves the straight line by a fiftieth of the sweep's thickness.
  const cut = (i: number, u0: number, p0: Vec3, u1: number, p1: Vec3, depth: number): void => {
    const u = (u0 + u1) / 2,
      p = pointAt(i, u);
    const a = apart(p0, p),
      b = apart(p, p1),
      c = apart(p0, p1);
    // Heron's area gives the height of the middle over the chord without subtracting nearly equal directions.
    const h = (a + b + c) / 2,
      sag = c > 0 ? (2 * Math.sqrt(Math.max(0, h * (h - a) * (h - b) * (h - c)))) / c : a;
    const turn = c > 0 ? (sag * 4) / c : Math.PI;
    const r = (v: number): number => valueAt(radii, radiusSlopes, i, v),
      bend = Math.abs(r(u) - (r(u0) + r(u1)) / 2);
    const straight = sag <= 1e-9 * c || (turn <= 0.04 && sag <= largest * 0.02);
    if (depth >= MAX_DEPTH || (straight && bend <= largest * 0.01)) {
      add(i, u1, p1);
      return;
    }
    cut(i, u0, p0, u, p, depth + 1);
    cut(i, u, p, u1, p1, depth + 1);
  };
  add(0, 0, points[0]!);
  // Never fewer than two pieces between points, so a bulge between two equal radii is not missed.
  for (let i = 0; i < n - 1; i++) {
    const middle = pointAt(i, 0.5);
    cut(i, 0, points[i]!, 0.5, middle, 1);
    cut(i, 0.5, middle, 1, points[i + 1]!, 1);
  }
  const count = wide.length;
  let axes: Float64Array | undefined;
  if (flat) axes = frames(at, count, options?.facing);
  else if (options?.facing !== undefined) vec3(options.facing, 'sdf sweep facing');
  return {
    count,
    at: Float64Array.from(at),
    wide: Float64Array.from(wide),
    thick: Float64Array.from(thick),
    axes,
    place: Float64Array.from(where)
  };
}

/** The section's axes at every station, square to the curve there and turned about it no more than they have to be. */
function frames(at: readonly number[], count: number, facing: Vec3 | undefined): Float64Array {
  const way = (a: number, b: number): [number, number, number] => [
    at[b * 3]! - at[a * 3]!,
    at[b * 3 + 1]! - at[a * 3 + 1]!,
    at[b * 3 + 2]! - at[a * 3 + 2]!
  ];
  const tangent = (s: number): [number, number, number] => {
    const from = Math.max(0, s - 1),
      came = way(from, s);
    let t = way(from, Math.min(count - 1, s + 1));
    // A curve that turns straight back has gone nowhere from the station before to the one after, and a section without
    // a direction has no width there: it keeps that of the way it came.
    if (len3(...t) <= len3(...came) * 1e-9) t = came;
    const l = len3(...t) || 1;
    return [t[0] / l, t[1] / l, t[2] / l];
  };
  const first = tangent(0);
  let v: [number, number, number];
  if (facing !== undefined) v = [...vec3(facing, 'sdf sweep facing')];
  else v = Math.abs(first[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  const out = new Float64Array(count * 6);
  for (let s = 0; s < count; s++) {
    const t = s === 0 ? first : tangent(s);
    const before = len3(v[0], v[1], v[2]),
      along = v[0] * t[0] + v[1] * t[1] + v[2] * t[2];
    v = [v[0] - along * t[0], v[1] - along * t[1], v[2] - along * t[2]];
    let l = len3(v[0], v[1], v[2]);
    if (!(l > before * 1e-3)) {
      if (s === 0) throw invalid('sdf sweep facing: it must point across the start of the curve');
      // The curve turned a right angle within one step, which only a kink in the points can do: start afresh.
      v =
        Math.abs(t[1]) < 0.9
          ? [-t[1] * t[0], 1 - t[1] * t[1], -t[1] * t[2]]
          : [-t[2] * t[0], -t[2] * t[1], 1 - t[2] ** 2];
      l = len3(v[0], v[1], v[2]);
    }
    v = [v[0] / l, v[1] / l, v[2] / l];
    out.set(v, s * 6);
    out.set([t[1] * v[2] - t[2] * v[1], t[2] * v[0] - t[0] * v[2], t[0] * v[1] - t[1] * v[0]], s * 6 + 3);
  }
  return out;
}

function boundsOf({ count, at, wide, thick, axes }: Stations): number[] {
  const out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let s = 0; s < count; s++) {
    const w = wide[s]!,
      h = thick[s]!,
      // Along the curve a flattened ball reaches as far as it is thin, and at the ends as far as it is wide.
      cap = s === 0 || s === count - 1 ? Math.max(w, h) : Math.min(w, h);
    for (let a = 0; a < 3; a++) {
      let reach = w;
      if (axes !== undefined) {
        const up = axes[s * 6 + a]!,
          side = axes[s * 6 + 3 + a]!;
        // Square to both is the curve. A little room is left for the turning within a piece.
        reach =
          Math.sqrt((h * up) ** 2 + (w * side) ** 2 + cap * cap * Math.max(0, 1 - up * up - side * side)) +
          0.01 * Math.max(w, h);
      }
      out[a] = Math.min(out[a]!, at[s * 3 + a]! - reach);
      out[a + 3] = Math.max(out[a + 3]!, at[s * 3 + a]! + reach);
    }
  }
  return out;
}

/** A flattened ball that closes one end: its centre, the way its flat side looks, and its two radii. */
interface Cap {
  /** The piece it closes, and at which of its ends: 0 or 1. */
  readonly piece: number;
  readonly place: number;
  readonly at: Vec3;
  readonly up: Vec3;
  readonly wide: number;
  readonly thick: number;
}

/**
 * The ball that swept the sweep ends as blunt as it is thin. A lock of hair ends in a round outline, so a disc as wide
 * as the sweep closes it, made so much smaller where the sweep narrows or widens towards its end that it touches the
 * walls without standing out of them.
 */
function capAt({ at, wide, thick, axes }: Stations, end: number, before: number): Cap | undefined {
  if (axes === undefined) return undefined;
  const flat = wide[end]! >= thick[end]!,
    a = Math.max(wide[end]!, thick[end]!),
    b = Math.min(wide[end]!, thick[end]!);
  if (!(a - b > a * 1e-6)) return undefined;
  const length = len3(
    at[end * 3]! - at[before * 3]!,
    at[end * 3 + 1]! - at[before * 3 + 1]!,
    at[end * 3 + 2]! - at[before * 3 + 2]!
  );
  const grow = (values: Float64Array): number => (values[end]! - values[before]!) / length;
  const longer = grow(flat ? wide : thick),
    thinner = grow(flat ? thick : wide);
  // The way the wall at the long side looks along the curve, and how far from the end's centre it passes.
  let lean = 0,
    pass = a;
  for (let step = 0; step < 24; step++) {
    lean = Math.max(-1, Math.min(1, -(a * longer * (1 - lean * lean) + b * thinner * lean * lean) / pass));
    pass = Math.sqrt(a * a * (1 - lean * lean) + b * b * lean * lean);
  }
  const wall = Math.min(1, thinner * thinner),
    rest = b * b - pass * pass * wall;
  if (!(wall < 1 && rest > b * b * 0.01)) return undefined;
  const o = end * 6 + (flat ? 0 : 3);
  return {
    piece: Math.min(end, before),
    place: end < before ? 0 : 1,
    at: [at[end * 3]!, at[end * 3 + 1]!, at[end * 3 + 2]!],
    up: [axes[o]!, axes[o + 1]!, axes[o + 2]!],
    wide: pass,
    thick: Math.min(pass, Math.sqrt(rest / (1 - wall)))
  };
}

/** How many numbers are kept of a piece. */
const WIDTH = 9;
/**
 * The nearest flattened ball is sought in at most this many steps. On the surface the first is the last, and near it the
 * second; a point deep inside, where two sides are equally near, takes the halving the rest are for.
 */
const STEPS = 20;

/**
 * Which ball of a round cone is nearest a point, from 0 at its start to 1 at its end: `axial` along the cone and `rho`
 * off its axis, `narrowing` what the ball loses on the way.
 */
function nearestBall(axial: number, rho: number, length: number, narrowing: number): number {
  // One end swallows the other: the piece is the larger ball.
  if (Math.abs(narrowing) >= length) return narrowing >= 0 ? 0 : 1;
  return clamp01((axial - (rho * narrowing) / Math.sqrt(length * length - narrowing * narrowing)) / length);
}

class Sweep extends SdfShape3D {
  readonly #s: Stations;
  /**
   * For every piece: its direction and its length; and for a flat one, at its middle, the long axis of its section and
   * the share its short one is of that, and how far its two ends may stand out of a piece that is so all along.
   */
  readonly #pieces: Float64Array;
  /** Enclosing balls of the pieces, a binary tree: the children of node i are 2i + 1 and 2i + 2. */
  readonly #balls: Float64Array;
  readonly #colors: readonly Float32Array[] | undefined;
  readonly #caps: readonly Cap[];
  // The piece the last question was answered by and the place on it, for the colour there.
  #hit = 0;
  #place = 0;

  constructor(stations: Stations, colors: readonly Float32Array[] | undefined, options?: SdfOptions3D) {
    super(options, boundsOf(stations));
    this.#s = stations;
    this.#colors = colors;
    const count = stations.count - 1,
      { at, wide, thick, axes } = stations,
      pieces = new Float64Array(count * WIDTH);
    for (let i = 0; i < count; i++) {
      const o = i * WIDTH,
        x = at[i * 3 + 3]! - at[i * 3]!,
        y = at[i * 3 + 4]! - at[i * 3 + 1]!,
        z = at[i * 3 + 5]! - at[i * 3 + 2]!,
        l = len3(x, y, z);
      pieces.set([x / (l || 1), y / (l || 1), z / (l || 1), l], o);
      if (axes === undefined) continue;
      const w = wide[i]! + wide[i + 1]!,
        h = thick[i]! + thick[i + 1]!,
        share = Math.min(w, h) / (Math.max(w, h) || 1) || 1,
        a = i * 6 + (h > w ? 0 : 3),
        ex = axes[a]! + axes[a + 6]!,
        ey = axes[a + 1]! + axes[a + 7]!,
        ez = axes[a + 2]! + axes[a + 8]!,
        e = len3(ex, ey, ez);
      let out = 0;
      for (let end = i; end <= i + 1; end++) {
        const long = (h > w ? thick : wide)[end]!,
          short = (h > w ? wide : thick)[end]!;
        // The two axes lie as far from the one between them, and half the length of their sum is the cosine of that.
        out = Math.max(
          out,
          Math.abs(long - short / share) + Math.abs(long - short) * Math.sqrt(Math.max(0, 1 - (e * e) / 4))
        );
      }
      pieces.set([ex / (e || 1), ey / (e || 1), ez / (e || 1), share, out], o + 4);
    }
    this.#pieces = pieces;
    this.#caps = [capAt(stations, 0, 1), capAt(stations, count, count - 1)].filter(cap => cap !== undefined);
    let size = 1;
    while (size < count) size *= 2;
    this.#balls = new Float64Array((2 * size - 1) * 4);
    this.#enclose(0, 0, count);
    answerWithin(this, (x, y, z, limit) =>
      this.#bound(0, x, y, z) >= limit ? limit : this.#nearest(0, 0, count, x, y, z, this.#capped(x, y, z, limit))
    );
  }

  #enclose(node: number, from: number, to: number): void {
    const balls = this.#balls,
      { at, wide, thick } = this.#s;
    let ax: number, ay: number, az: number, ar: number, bx: number, by: number, bz: number, br: number;
    if (to - from === 1) {
      const a = from * 3;
      ax = at[a]!;
      ay = at[a + 1]!;
      az = at[a + 2]!;
      ar = Math.max(wide[from]!, thick[from]!);
      bx = at[a + 3]!;
      by = at[a + 4]!;
      bz = at[a + 5]!;
      br = Math.max(wide[to]!, thick[to]!);
    } else {
      const middle = (from + to) >> 1,
        l = node * 2 + 1,
        r = l + 1;
      this.#enclose(l, from, middle);
      this.#enclose(r, middle, to);
      ax = balls[l * 4]!;
      ay = balls[l * 4 + 1]!;
      az = balls[l * 4 + 2]!;
      ar = balls[l * 4 + 3]!;
      bx = balls[r * 4]!;
      by = balls[r * 4 + 1]!;
      bz = balls[r * 4 + 2]!;
      br = balls[r * 4 + 3]!;
    }
    // The smallest ball round two balls.
    const d = len3(bx - ax, by - ay, bz - az);
    if (d + br <= ar) balls.set([ax, ay, az, ar], node * 4);
    else if (d + ar <= br) balls.set([bx, by, bz, br], node * 4);
    else {
      const r = (d + ar + br) / 2,
        t = (r - ar) / d;
      // Grown by a hair, so rounding cannot leave a piece outside its ball.
      balls.set([ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, r * (1 + 1e-9)], node * 4);
    }
  }

  protected local(x: number, y: number, z: number): number {
    return this.#nearest(0, 0, this.#s.count - 1, x, y, z, this.#capped(x, y, z, Infinity));
  }

  /** The distance to the discs at the ends, or `best` when that is less. */
  #capped(x: number, y: number, z: number, best: number): number {
    for (const { at, up, wide, thick, piece, place } of this.#caps) {
      const px = x - at[0],
        py = y - at[1],
        pz = z - at[2],
        far = px * px + py * py + pz * pz;
      if (Math.sqrt(far) - wide >= best) continue;
      const v = px * up[0] + py * up[1] + pz * up[2],
        d = ellipse(Math.sqrt(Math.max(0, far - v * v)), v, wide, thick);
      if (d < best) {
        best = d;
        this.#hit = piece;
        this.#place = place;
      }
    }
    return best;
  }

  #nearest(node: number, from: number, to: number, x: number, y: number, z: number, best: number): number {
    if (to - from === 1) {
      return this.#s.axes === undefined ? this.#round(from, x, y, z, best) : this.#flat(from, x, y, z, best);
    }
    const middle = (from + to) >> 1,
      l = node * 2 + 1,
      a = this.#bound(l, x, y, z),
      b = this.#bound(l + 1, x, y, z);
    if (a <= b) {
      if (a < best) best = this.#nearest(l, from, middle, x, y, z, best);
      if (b < best) best = this.#nearest(l + 1, middle, to, x, y, z, best);
    } else {
      if (b < best) best = this.#nearest(l + 1, middle, to, x, y, z, best);
      if (a < best) best = this.#nearest(l, from, middle, x, y, z, best);
    }
    return best;
  }

  /** The least any piece under a node can answer. */
  #bound(node: number, x: number, y: number, z: number): number {
    const b = this.#balls,
      o = node * 4;
    return len3(x - b[o]!, y - b[o + 1]!, z - b[o + 2]!) - b[o + 3]!;
  }

  /** The distance to a round piece, or `best` when that is less. */
  #round(i: number, x: number, y: number, z: number, best: number): number {
    const { at, wide } = this.#s,
      p = this.#pieces,
      o = i * WIDTH,
      length = p[o + 3]!,
      from = wide[i]!,
      narrowing = from - wide[i + 1]!;
    const px = x - at[i * 3]!,
      py = y - at[i * 3 + 1]!,
      pz = z - at[i * 3 + 2]!;
    const axial = px * p[o]! + py * p[o + 1]! + pz * p[o + 2]!,
      rho = Math.sqrt(Math.max(0, px * px + py * py + pz * pz - axial * axial));
    const t = nearestBall(axial, rho, length, narrowing),
      over = axial - t * length,
      d = Math.sqrt(over * over + rho * rho) - (from - narrowing * t);
    if (d >= best) return best;
    this.#hit = i;
    this.#place = t;
    return d;
  }

  /** The distance to a flat piece, or `best` when that is less. */
  #flat(i: number, x: number, y: number, z: number, best: number): number {
    const { at, wide, thick } = this.#s,
      axes = this.#s.axes!,
      p = this.#pieces,
      o = i * WIDTH,
      length = p[o + 3]!,
      share = p[o + 7]!;
    const px = x - at[i * 3]!,
      py = y - at[i * 3 + 1]!,
      pz = z - at[i * 3 + 2]!;
    // Squeezed along the long axis until the flattened balls are round, the piece is a round cone, and the ball that
    // is nearest is found as for one.
    const e = (px * p[o + 4]! + py * p[o + 5]! + pz * p[o + 6]!) * (1 - share),
      sx = px - e * p[o + 4]!,
      sy = py - e * p[o + 5]!,
      sz = pz - e * p[o + 6]!;
    const from = Math.min(wide[i]!, thick[i]!),
      narrowing = from - Math.min(wide[i + 1]!, thick[i + 1]!);
    const axial = sx * p[o]! + sy * p[o + 1]! + sz * p[o + 2]!,
      rho = Math.sqrt(Math.max(0, sx * sx + sy * sy + sz * sz - axial * axial));
    let t = nearestBall(axial, rho, length, narrowing);
    const over = axial - t * length,
      squeezed = Math.sqrt(over * over + rho * rho) - (from - narrowing * t);
    // Squeezing brings things nearer, never further apart, so that distance is mostly enough to rule the piece out.
    if ((squeezed > 0 ? squeezed : squeezed / share) - p[o + 8]! >= best) return best;
    let d = Infinity,
      place = t,
      lo = 0,
      hi = 1,
      rising = false,
      falling = false;
    // On the surface that is the ball; off it the nearest one is a little further along, and sought from there. The
    // distances to the balls along a piece have one least value, or are as good as that: neighbours differ very little.
    for (let step = 0; step < STEPS; step++) {
      const w = wide[i]! + (wide[i + 1]! - wide[i]!) * t,
        h = thick[i]! + (thick[i + 1]! - thick[i]!) * t,
        upright = h > w,
        a = upright ? h : w,
        b = upright ? w : h,
        k = i * 6 + (upright ? 0 : 3);
      let ex = axes[k]! + (axes[k + 6]! - axes[k]!) * t,
        ey = axes[k + 1]! + (axes[k + 7]! - axes[k + 1]!) * t,
        ez = axes[k + 2]! + (axes[k + 8]! - axes[k + 2]!) * t;
      const l = len3(ex, ey, ez) || 1;
      ex /= l;
      ey /= l;
      ez /= l;
      const qx = px - p[o]! * length * t,
        qy = py - p[o + 1]! * length * t,
        qz = pz - p[o + 2]! * length * t;
      const u = qx * ex + qy * ey + qz * ez,
        v = Math.sqrt(Math.max(0, qx * qx + qy * qy + qz * qz - u * u));
      const found = ellipse(u, v, a, b);
      if (found < d) {
        d = found;
        place = t;
      }
      if (step === STEPS - 1) break;
      // How the answer changes on the way to the next ball. A ball touches the plane square to the way to the point, the
      // normal, so only what moves along the normal counts: its centre goes along the piece, its axes grow and turn.
      // The normal is `nu` along the long axis and `nv` off it; the piece runs `tilt` along that axis and `off` off it.
      const nu = u < 0 ? -outward : outward,
        nv = Math.sqrt(Math.max(0, 1 - nu * nu)),
        tilt = ex * p[o]! + ey * p[o + 1]! + ez * p[o + 2]!,
        off = v > 0 ? (qx * p[o]! + qy * p[o + 1]! + qz * p[o + 2]! - u * tilt) / v : 0,
        turned =
          v > 0
            ? (qx * (axes[k + 6]! - axes[k]!) +
                qy * (axes[k + 7]! - axes[k + 1]!) +
                qz * (axes[k + 8]! - axes[k + 2]!)) /
              v
            : 0;
      const long = upright ? thick : wide,
        short = upright ? wide : thick,
        growA = long[i + 1]! - long[i]!,
        growB = short[i + 1]! - short[i]!,
        // Where the sweep comes to a point the axes are taken a hair before it, for they still shrink towards it.
        ga = Math.max(a, Math.abs(growA) * 1e-6),
        gb = Math.max(b, Math.abs(growB) * 1e-6),
        reach = Math.sqrt(ga * ga * nu * nu + gb * gb * nv * nv) || 1,
        grown = (ga * growA * nu * nu + gb * growB * nv * nv) / reach,
        uneven = ((ga * ga - gb * gb) * nu * nv) / reach;
      const rate = -length * (nu * tilt + nv * off) - grown - uneven * turned;
      // And how fast that changes, which the two radii of the ball's surface at the nearest point give: round the long
      // axis and along it.
      const least = 1e-6 * (1 + ga),
        round = length * length * Math.max(0, 1 - tilt * tilt - off * off),
        along = length * (nv * tilt - nu * off) + (2 * nu * nv * (ga * growA - gb * growB) - grown * uneven) / reach,
        curved =
          round / Math.max(least, found + (gb * gb) / reach) +
          (along * along) / Math.max(least, found + (ga * ga * gb * gb) / (reach * reach * reach));
      if (rate > 0) {
        hi = t;
        falling = true;
      } else {
        lo = t;
        rising = true;
      }
      // Newton's step; one that leaves the stretch the answer must lie in goes to its middle, or to an end not yet seen.
      let next = t - rate / curved;
      if (!(next > lo)) next = rising ? (lo + hi) / 2 : 0;
      else if (!(next < hi)) next = falling ? (lo + hi) / 2 : 1;
      if (Math.abs(rate * (next - t)) < 1e-6 * ga) break;
      t = next;
    }
    if (d >= best) return best;
    this.#hit = i;
    this.#place = place;
    return d;
  }

  protected override localColor(x: number, y: number, z: number, out: Float32Array, paint: Float32Array): void {
    const colors = this.#colors;
    if (colors === undefined) {
      out.set(paint);
      return;
    }
    this.local(x, y, z);
    const i = this.#hit,
      place = this.#s.place,
      where = place[i]! + (place[i + 1]! - place[i]!) * this.#place;
    const from = Math.min(colors.length - 2, Math.floor(where));
    mix3(out, colors[from]!, colors[from + 1]!, clamp01(where - from));
  }
}

function colorsOf(
  options: SdfSweepOptions3D | undefined,
  stations: Stations,
  points: number
): Float32Array[] | undefined {
  const list = options?.colors;
  if (list === undefined) return undefined;
  if (options!.color !== undefined) throw invalid('sdf sweep colors: give colors or color, not both');
  if (!Array.isArray(list) || (list.length !== points && list.length !== 2))
    throw invalid('sdf sweep colors: give two or ' + points + ', one a point');
  const read = list.map((c, i) => linear(c as ColorInput3D, 'sdf sweep colors ' + i));
  if (read.length === points) return read;
  // Two colours over a curve of many points: blended by length.
  const lengths = new Float64Array(points);
  let sum = 0;
  for (let s = 1; s < stations.count; s++) {
    const a = s * 3 - 3,
      at = stations.at;
    sum += len3(at[a + 3]! - at[a]!, at[a + 4]! - at[a + 1]!, at[a + 5]! - at[a + 2]!);
    if (Number.isInteger(stations.place[s]!)) lengths[stations.place[s]!] = sum;
  }
  return Array.from(lengths, l => {
    const out = new Float32Array(3);
    mix3(out, read[0]!, read[1]!, l / sum);
    return out;
  });
}

/**
 * A body carried along a smooth curve through `points`, thick by `radius`: one number, one a point, or [start, end];
 * 0 comes to a point. Tails, horns, locks of hair, tentacles, branches, folds of cloth. Round unless `aspect` flattens
 * it, and closed at both ends. Two points make a straight one.
 *
 *     sdfSweep([[0, 0.5, -0.3], [0, 0.45, -0.7], [0, 0.8, -1]], [0.06, 0.14, 0], { color: RED })
 */
export function sdfSweep(
  points: readonly Vec3[],
  radius: number | readonly number[],
  options?: SdfSweepOptions3D
): SdfShape3D {
  if (options === null || (options !== undefined && typeof options !== 'object')) throw invalid('sdf options');
  if (!Array.isArray(points) || points.length < 2) throw invalid('sdf sweep points: give two or more');
  if (points.length > MAX_POINTS)
    throw new World3DError('WORLD3D_BUDGET', 'sdf sweep points: ' + points.length + ', at most ' + MAX_POINTS);
  const list = points.map((p, i): Vec3 => {
    const v = vec3(p, 'sdf sweep points ' + i);
    return [v[0], v[1], v[2]];
  });
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!,
      b = list[i]!;
    // Two points in one place give the curve no direction there, and a gap no radius could be read across.
    const apart = len3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (!(apart > 1e-9 * (1 + len3(b[0], b[1], b[2]))))
      throw invalid('sdf sweep points ' + (i - 1) + ' and ' + i + ' are in the same place');
  }
  const stations = stationsOf(list, radius, options);
  const colors = colorsOf(options, stations, list.length);
  if (colors === undefined) return new Sweep(stations, undefined, options);
  // The first colour stands for the shape where a group asks whether it has one: a cut that has paints what it leaves.
  const first = colors[0]!;
  return new Sweep(stations, colors, { ...options, color: [first[0]!, first[1]!, first[2]!] });
}
