// SPDX-License-Identifier: Apache-2.0
// Turns one number that changes over a clip into few keys that Wing can edit and that play back within a tolerance.
//
// The number is known on a grid of SUB steps a frame. It may jump at whole frames only, so whole frames also keep the
// value just before the jump. Keys sit on whole frames where they can: an artist then finds them where the old clip
// had them. Curves are judged the way Egret Bones plays them, which joins ten points of the curve with straight lines.

export const SUB = 8;

/** `at[u]` is the value at step u, at the last one what stays when the clip is over; `before[k]` that just before frame k. */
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
    if (u % SUB || u === 0) return false;
    this.hair ??= this.spread(this.at[0]) * 1e-5;
    return Math.abs(this.at[u] - this.end(u)) > Math.max(tolerance, this.hair);
  }
  /** The largest distance from `value`. */
  spread(value) {
    let worst = 0;
    for (const v of this.at) worst = Math.max(worst, Math.abs(v - value));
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
  keys.push({ f: channel.frames, v: channel.at[last] });
  return keys;
}

/**
 * Keys `{ f, values, curve }` for numbers that change together, as the points of a mesh do: from key to key one number
 * runs from 0 to 1 for all of them. `channels` are x and y of the points in turn. A stretch goes on as long as the points
 * keep to straight ways and to one pace. `anchors` are the frames at which the old clip had keys, `hints` their curves.
 */
export function fitPoints(channels, tolerance, { anchors = [], hints = null } = {}) {
  const { frames } = channels[0],
    keys = [],
    at = u => channels.map(c => c.at[u]),
    end = u => channels.map(c => c.end(u)),
    far = (p, q) => {
      let most = 0;
      for (let i = 0; i < p.length; i += 2) most = Math.max(most, Math.hypot(p[i] - q[i], p[i + 1] - q[i + 1]));
      return most;
    },
    jumps = new Set();
  for (let k = 1; k <= frames; k++) if (far(at(k * SUB), end(k * SUB)) > tolerance * 0.1) jumps.add(k * SUB);
  /** How far along the points are at every step between two, or null where they do not go straight. */
  function way(from, to) {
    const p = at(from),
      q = end(to),
      total = p.reduce((sum, v, i) => sum + (q[i] - v) ** 2, 0),
      shares = [0];
    let off = 0;
    for (let u = from + 1; u < to; u++) {
      if (jumps.has(u)) return null;
      const now = at(u),
        share = total ? now.reduce((sum, v, i) => sum + (v - p[i]) * (q[i] - p[i]), 0) / total : 0,
        straight = p.map((v, i) => v + (q[i] - v) * share);
      off = Math.max(off, far(now, straight));
      if (off > tolerance / 2) return null;
      shares.push(share);
    }
    return { p, q, shares: [...shares, 1], move: far(p, q), left: tolerance - off };
  }
  /** Within a frame: a key at every step that a line in time does not reach. */
  function steps(from, to) {
    while (from < to) {
      const p = at(from);
      let next = to;
      for (; next > from + 1; next--) {
        const q = end(next);
        let good = true;
        for (let u = from + 1; u < next && good; u++)
          good =
            far(
              at(u),
              p.map((v, i) => v + ((q[i] - v) * (u - from)) / (next - from))
            ) <=
            tolerance * 3;
        if (good) break;
      }
      keys.push({ f: from / SUB, values: p });
      from = next;
    }
  }
  function lay(from, to, { p, q, shares, move, left }, hint) {
    const f = from / SUB;
    if (move <= tolerance * 0.1) keys.push({ f, values: p, ...(jumps.has(to) ? { curve: 'stepped' } : {}) });
    else {
      const pace = new Channel((to - from) / SUB);
      shares.forEach((v, u) => {
        pace.at[u] = v;
        if (u % SUB === 0) pace.before[u / SUB] = v;
      });
      const marks = fitChannel(pace, Math.min(0.5, left / move), {
        anchors: [],
        hints: hint ? new Map([[0, hint]]) : null
      });
      marks.slice(0, -1).forEach(({ f: g, v, curve }, i) => {
        const span = marks[i + 1].v - v;
        keys.push({
          f: f + g,
          values: p.map((x, k) => x + (q[k] - x) * v),
          ...(curve === 'stepped' ? { curve } : {}),
          ...(Array.isArray(curve) && Math.abs(span) > 1e-9
            ? { curve: [f + curve[0], (curve[1] - v) / span, f + curve[2], (curve[3] - v) / span] }
            : {})
        });
      });
    }
  }
  const marks = [...new Set([0, ...anchors.map(a => a * SUB), ...jumps, frames * SUB])]
    .filter(u => u % SUB === 0 && u >= 0 && u <= frames * SUB)
    .sort((a, b) => a - b);
  marks.slice(0, -1).forEach((mark, i) => {
    const limit = marks[i + 1];
    for (let from = mark; from < limit; ) {
      let to = limit,
        found = way(from, to);
      const hint = found && from === mark ? hints?.get(from / SUB) : null;
      if (!found) {
        // The furthest whole frame that can be reached: twice as far each time, then by halves.
        let good = 0,
          bad = (limit - from) / SUB;
        for (let k = 1; k < bad; k *= 2) {
          const one = way(from, from + k * SUB);
          if (!one) bad = k;
          else [good, found] = [k, one];
        }
        while (bad - good > 1) {
          const middle = (good + bad) >> 1,
            one = way(from, from + middle * SUB);
          if (one) [good, found] = [middle, one];
          else bad = middle;
        }
        to = from + Math.max(1, good) * SUB;
      }
      if (found) lay(from, to, found, hint);
      else steps(from, to);
      if (jumps.has(to) && keys.at(-1).curve !== 'stepped') keys.push({ f: to / SUB - 0.002, values: end(to) });
      from = to;
    }
  });
  keys.push({ f: frames, values: at(frames * SUB) });
  const same = (a, b) => far(a.values, b.values) < 1e-3;
  return keys.filter((k, i) => {
    const [a, b] = [keys[i - 1], keys[i + 1]];
    return !a || !b || a.curve || k.curve || !same(a, k) || !same(k, b);
  });
}
