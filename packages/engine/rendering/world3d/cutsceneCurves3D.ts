// SPDX-License-Identifier: Apache-2.0
// Curves of a cutscene, compiled to flat arrays, and the small repeatable noise behind camera shake and idle eyes.
// Everything here is a pure function of time: a value read after a jump is the value read after playing up to it.
import { quatNormalize, quatSlerp } from './math3D.js';

export const EASE_NAMES_3D = ['linear', 'step', 'smooth', 'in', 'out', 'spline'] as const;
export type EaseName3D = (typeof EASE_NAMES_3D)[number];
const STEP = 1,
  SMOOTH = 2,
  IN = 3,
  OUT = 4,
  SPLINE = 5;

/** Keys of one animated value. An ease belongs to the key it starts from. */
export interface CompiledCurve3D {
  readonly size: number;
  /** Values are unit quaternions: turned between, not added. */
  readonly turn: boolean;
  readonly times: Float64Array;
  readonly values: Float64Array;
  readonly eases: Uint8Array;
  /** Last key used: a shortcut for the search, never part of the answer. */
  hint: number;
}

const from = new Float64Array(4),
  to = new Float64Array(4),
  turned = new Float64Array(4);

/** 0 to 1 with a soft start and end. */
export function smooth3D(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

/** Index of the key at or before `time`, for a time inside the keys. */
export function keyAt3D(times: ArrayLike<number>, time: number, hint: number): number {
  const last = times.length - 1;
  if (hint >= 0 && hint < last && times[hint]! <= time) {
    if (time < times[hint + 1]!) return hint;
    if (hint + 1 < last && time < times[hint + 2]!) return hint + 1;
  }
  let low = 0,
    high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle]! <= time) low = middle;
    else high = middle;
  }
  return low;
}

/** Slope of a spline at a key; it comes to rest where the neighbouring stretch is not a spline. */
function slope(curve: CompiledCurve3D, key: number, part: number): number {
  const { times, values, eases, size } = curve;
  if (key === 0 || key === times.length - 1 || eases[key - 1] !== SPLINE || eases[key] !== SPLINE) return 0;
  return (values[(key + 1) * size + part]! - values[(key - 1) * size + part]!) / (times[key + 1]! - times[key - 1]!);
}

/** Write the value at `time` into `out`; before the first key and after the last it is that key's value. */
export function sampleCurve3D(curve: CompiledCurve3D, time: number, out: Float64Array): void {
  const { times, values, size } = curve,
    last = times.length - 1;
  let key = 0,
    t = 0;
  if (time >= times[last]!) key = last;
  else if (time > times[0]!) {
    key = curve.hint = keyAt3D(times, time, curve.hint);
    t = (time - times[key]!) / (times[key + 1]! - times[key]!);
  }
  const a = key * size,
    b = a + size,
    ease = curve.eases[key]!;
  if (t === 0 || ease === STEP) {
    for (let i = 0; i < size; i++) out[i] = values[a + i]!;
    return;
  }
  if (ease === SPLINE) {
    const span = times[key + 1]! - times[key]!,
      t2 = t * t,
      t3 = t2 * t;
    for (let i = 0; i < size; i++)
      out[i] =
        (2 * t3 - 3 * t2 + 1) * values[a + i]! +
        (t3 - 2 * t2 + t) * span * slope(curve, key, i) +
        (3 * t2 - 2 * t3) * values[b + i]! +
        (t3 - t2) * span * slope(curve, key + 1, i);
    if (curve.turn) quatNormalize(out, out);
    return;
  }
  if (ease === SMOOTH) t = smooth3D(t);
  else if (ease === IN) t *= t;
  else if (ease === OUT) t *= 2 - t;
  if (curve.turn) {
    for (let i = 0; i < 4; i++) {
      from[i] = values[a + i]!;
      to[i] = values[b + i]!;
    }
    quatSlerp(turned, from, to, t);
    for (let i = 0; i < 4; i++) out[i] = turned[i]!;
    return;
  }
  for (let i = 0; i < size; i++) out[i] = values[a + i]! + (values[b + i]! - values[a + i]!) * t;
}

/** A repeatable value in [0, 1) for a whole number, a seed and a channel. */
export function hash3D(index: number, seed: number, channel: number): number {
  let h = Math.imul(index | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1) ^ Math.imul(channel | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function octave(at: number, seed: number, channel: number): number {
  const cell = Math.floor(at),
    t = at - cell,
    a = hash3D(cell, seed, channel),
    b = hash3D(cell + 1, seed, channel);
  return (a + (b - a) * t * t * t * (t * (t * 6 - 15) + 10)) * 2 - 1;
}
/** Smooth repeatable noise in [-1, 1], about `frequency` swings a second. */
export function wander3D(time: number, frequency: number, seed: number, channel: number): number {
  const at = time * frequency;
  return (octave(at, seed, channel) + 0.5 * octave(at * 2.17 + 19.3, seed, channel + 64)) / 1.5;
}

/** When a cue plays, and how it comes and goes. */
export interface CompiledSpan3D {
  readonly start: number;
  readonly end: number;
  /** `end`, or Infinity for a cue that lasts to the end of the cutscene, whose last frame still shows it. */
  readonly until: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
}
/** How far a cue is faded in at `time`: 0 outside it, 1 in its middle. */
export function spanWeight3D(span: CompiledSpan3D, time: number): number {
  if (time < span.start || time >= span.until) return 0;
  const into = span.fadeIn > 0 ? smooth3D((time - span.start) / span.fadeIn) : 1,
    out = span.fadeOut > 0 ? smooth3D((span.end - time) / span.fadeOut) : 1;
  return into < out ? into : out;
}
