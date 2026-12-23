// SPDX-License-Identifier: Apache-2.0
// Turns one number that changes over a clip into few keys that Wing can edit and that play back within a tolerance.
//
// The number is known on a grid of SUB steps a frame. It may jump at whole frames only, so whole frames also keep the
// value just before the jump. Keys sit on whole frames where they can: an artist then finds them where the old clip
// had them. Curves are judged the way Egret Bones plays them, which joins ten points of the curve with straight lines.

export const SUB = 8;

/** `at[u]` is the value at step u, `before[k]` the value just before frame k. */
export class Channel {
  constructor(frames) {
    this.frames = frames;
    this.at = new Float64Array(frames * SUB + 1);
    this.before = new Float64Array(frames + 1);
  }
  end(u) {
    return u % SUB ? this.at[u] : this.before[u / SUB];
  }
  /** Whether the value jumps at a step. The two sides were read a hair apart, so a steep slope alone is no jump. */
  jumps(u, tolerance) {
    if (u % SUB || u === 0 || u >= this.at.length - 1) return false;
    this.hair ??= this.spread(this.at[0]) * 1e-5;
    return Math.abs(this.at[u] - this.end(u)) > Math.max(tolerance, this.hair);
  }
  /** The largest distance from `value`. */
  spread(value) {
    let worst = 0;
    for (let u = 0; u < this.at.length - 1; u++) worst = Math.max(worst, Math.abs(this.at[u] - value));
    for (let k = 1; k <= this.frames; k++) worst = Math.max(worst, Math.abs(this.before[k] - value));
    return worst;
  }
}

const cubic = (a, b, c, d, s) => {
  const r = 1 - s;
  return r * r * r * a + 3 * r * r * s * b + 3 * r * s * s * c + s * s * s * d;
};
/** How far a curve strays from the channel between two steps, sampled as Egret Bones samples it. */
function curveError(channel, from, to, curve, limit) {
  const t0 = from / SUB,
    t1 = to / SUB,
    v0 = channel.at[from],
    v1 = channel.end(to);
  const xs = [t0],
    ys = [v0];
  for (let k = 1; k < 10; k++) {
    xs.push(cubic(t0, curve[0], curve[2], t1, k / 10));
    ys.push(cubic(v0, curve[1], curve[3], v1, k / 10));
  }
  xs.push(t1);
  ys.push(v1);
  let worst = 0,
    i = 1;
  for (let u = from + 1; u < to; u++) {
    const t = u / SUB;
    while (i < 10 && xs[i] < t) i++;
    const span = xs[i] - xs[i - 1];
    const y = span > 0 ? ys[i - 1] + ((t - xs[i - 1]) / span) * (ys[i] - ys[i - 1]) : ys[i];
    worst = Math.max(worst, Math.abs(y - channel.at[u]));
    if (worst > limit) return worst;
  }
  return worst;
}
function lineError(channel, from, to) {
  const v0 = channel.at[from],
    v1 = channel.end(to),
    n = to - from;
  let worst = 0;
  for (let u = from + 1; u < to; u++)
    worst = Math.max(worst, Math.abs(v0 + ((v1 - v0) * (u - from)) / n - channel.at[u]));
  return worst;
}
/** The cubic through both ends that lies closest to the samples, with handles at the thirds. */
function closestCubic(channel, from, to) {
  const v0 = channel.at[from],
    v1 = channel.end(to),
    n = to - from;
  let a = 0,
    b = 0,
    c = 0,
    p = 0,
    q = 0;
  for (let u = from + 1; u < to; u++) {
    const s = (u - from) / n,
      r = 1 - s,
      B1 = 3 * r * r * s,
      B2 = 3 * r * s * s;
    const rest = channel.at[u] - r * r * r * v0 - s * s * s * v1;
    a += B1 * B1;
    b += B1 * B2;
    c += B2 * B2;
    p += B1 * rest;
    q += B2 * rest;
  }
  const d = a * c - b * b;
  if (!(Math.abs(d) > 1e-12)) return null;
  return [(from + n / 3) / SUB, (p * c - q * b) / d, (from + (2 * n) / 3) / SUB, (a * q - b * p) / d];
}

/**
 * One key for the stretch between two steps, or null when nothing within the tolerance is found.
 * `hint` is the curve the old key had, as fractions of its length and change.
 */
function stretch(channel, from, to, tolerance, hint) {
  const v0 = channel.at[from],
    v1 = channel.end(to),
    jumps = channel.jumps(to, tolerance);
  let flat = Math.abs(v1 - v0);
  for (let u = from + 1; u < to && flat <= tolerance; u++) flat = Math.max(flat, Math.abs(channel.at[u] - v0));
  if (jumps) return flat <= tolerance ? { curve: 'stepped' } : null;
  if (flat <= tolerance * 0.1) return {};
  // An old curve is kept even where a straight line would do: the artist drew it.
  if (hint) {
    const t = from / SUB,
      n = (to - from) / SUB,
      dv = v1 - v0;
    const curve = [t + hint[0] * n, v0 + hint[1] * dv, t + hint[2] * n, v0 + hint[3] * dv];
    if (curveError(channel, from, to, curve, tolerance) <= tolerance) return { curve };
  }
  if (lineError(channel, from, to) <= tolerance) return {};
  if (to - from < 4) return null;
  const curve = closestCubic(channel, from, to);
  return curve && curveError(channel, from, to, curve, tolerance) <= tolerance ? { curve } : null;
}

/**
 * Keys `{ f, v, curve }`, `f` in frames, `curve` absent (straight), 'stepped' or four numbers in frames and values.
 * With `anchors` the keys stay on the frames the old clip had and more are added between them where one curve does not
 * reach. Without, the stretches are as long as the tolerance allows: for numbers no artist ever keyed.
 */
export function fitChannel(channel, tolerance, { anchors = null, hints = null } = {}) {
  const last = channel.frames * SUB,
    keys = [];
  const put = (u, more) => keys.push({ f: u / SUB, v: channel.at[u], ...more });
  function between(from, to, hint) {
    const key = stretch(channel, from, to, tolerance, hint);
    if (key) return put(from, key);
    const whole = [];
    for (let k = Math.floor(from / SUB) + 1; k * SUB < to; k++) whole.push(k * SUB);
    if (!whole.length) {
      if (to - from <= 1 || (jumpsAt(to) && lineError(channel, from, to) <= tolerance * 3)) return cliff(from, to);
      // Within one frame of the old clip a key more is worth it only for a mistake that could be seen.
      const near = stretch(channel, from, to, tolerance * 3, null);
      if (near) return put(from, near);
      const middle = from + Math.ceil((to - from) / 2);
      between(from, middle);
      return between(middle, to);
    }
    // Split where a straight line is furthest off, on a whole frame; near a jump, as late as possible.
    if (jumpsAt(to)) {
      between(from, whole.at(-1));
      return between(whole.at(-1), to);
    }
    let best = whole[whole.length >> 1],
      worst = -1;
    const v0 = channel.at[from],
      v1 = channel.end(to);
    for (const u of whole) {
      const e = Math.abs(v0 + ((v1 - v0) * (u - from)) / (to - from) - channel.at[u]);
      if (e > worst) [worst, best] = [e, u];
    }
    if (worst <= tolerance) best = whole[whole.length >> 1];
    between(from, best);
    between(best, to);
  }
  const jumpsAt = u => channel.jumps(u, tolerance);
  // The value moves and then jumps: a key a hair before the jump keeps both.
  function cliff(from, to) {
    put(from);
    if (jumpsAt(to)) keys.push({ f: to / SUB - 0.002, v: channel.end(to) });
  }
  if (anchors) {
    const marks = [...new Set([0, ...anchors.filter(a => a > 0 && a < channel.frames), channel.frames])].sort(
      (a, b) => a - b
    );
    for (let i = 0; i + 1 < marks.length; i++) between(marks[i] * SUB, marks[i + 1] * SUB, hints?.get(marks[i]));
  } else {
    let from = 0;
    while (from < last) {
      const reach = to => stretch(channel, from, to, tolerance, null);
      const first = Math.floor(from / SUB) + 1;
      let good = 0,
        step = 1,
        k = first;
      while (k <= channel.frames && reach(k * SUB)) {
        good = k;
        k = Math.min(channel.frames + (good === channel.frames), k + step);
        step *= 2;
      }
      let bad = Math.min(k, channel.frames + 1);
      while (good && bad - good > 1) {
        const middle = (good + bad) >> 1;
        if (reach(middle * SUB)) good = middle;
        else bad = middle;
      }
      if (!good) {
        between(from, first * SUB);
        from = first * SUB;
      } else {
        put(from, reach(good * SUB));
        from = good * SUB;
      }
    }
  }
  keys.push({ f: channel.frames, v: channel.before[channel.frames] });
  return keys;
}
