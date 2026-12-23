// SPDX-License-Identifier: Apache-2.0
/** A device puts a corner of a triangle on one of so many places along a pixel. */
export const PLACES = 256;
const MIDDLE = PLACES / 2;
const { abs, ceil, fround, max, min, round, sign } = Math;

/** Graphics units of Apple leave out what the lowest digits of two numbers give to these digits of their product. */
const LEFT_OUT = 18;
/** What they add before they cut the product off: half of the last digit, and something for what was left out. */
const CARRY = 0.546875 * 2 ** 23;
const single = new Float32Array(1),
  bits = new Uint32Array(single.buffer);
let isApple = false;

/** Tells which device draws the stage, by the name that `deviceOf` gives. */
export function drawnBy(device) {
  isApple = /\bapple\b/i.test(device);
}

/** What a browser calls its graphics device. Some name it only to those who ask for the extension. */
export function deviceOf(gl) {
  const name = String(gl.getParameter(gl.RENDERER)),
    info = /webkit/i.test(name) ? gl.getExtension('WEBGL_debug_renderer_info') : null;
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : name;
}

/** The digits of a single precision number as a whole number. */
function digitsOf(value) {
  single[0] = value;
  return (bits[0] & 0x7fffff) | 0x800000;
}

/** The power of two it begins with, and its sign. */
function leadOf(value) {
  single[0] = value;
  bits[0] &= 0xff800000;
  return single[0];
}

/**
 * The product of two single precision numbers as the graphics units of Apple make it on the way to a pixel. It is not
 * always the nearest number. It was measured with 84,000 corners next to the middle between two places, on canvases of
 * 38 sizes. The nearest number put 521 of them in a wrong place. This one did so with 30, all of them on a canvas of 1284
 * pixels, by which the device divides in its own way.
 */
function product(one, other) {
  const a = digitsOf(one),
    b = digitsOf(other);
  let sum = a * b + CARRY;
  for (let i = 0; i < LEFT_OUT; i++) if ((a >> i) & 1) sum -= (b & ((1 << (LEFT_OUT - i)) - 1)) * 2 ** i;
  const exact = sum * leadOf(one) * leadOf(other) * 2 ** -46;
  single[0] = exact;
  if (abs(single[0]) > abs(exact)) bits[0]--;
  return single[0];
}

/**
 * The place of a corner, counted from the left or from the bottom. The shader of the classic renderer turns it into a
 * share of the stage, and the device turns that into pixels, both in single precision. Only next to the middle between
 * two places the last digit decides. Devices of others are not measured, and are taken to give the nearest number.
 */
function placeOf(share, half) {
  const at = fround(fround(share * half) + half) * PLACES,
    place = round(at);
  if (!isApple || share === 0 || abs(at - place) < 0.5 - half * 2 ** -13) return place;
  return round(fround(product(share, half) + half) * PLACES);
}

/**
 * The place across where the device has a corner of the classic renderer. `half` is half the width that renderer
 * reckons with, and `shown` half of the pixels its canvas has. A stage scaled to 1989.75 pixels has a canvas of 1989,
 * and all that is drawn is that much narrower.
 */
export const columnOf = (x, half, shown = half) => placeOf(fround(fround(x) * fround(1 / half) - 1), shown);
/** The place down where the device has it, whose rows count from the bottom. The halves are those of the height. */
export const rowOf = (y, half, shown = half) =>
  2 * shown * PLACES - placeOf(fround(1 - fround(y) * fround(1 / half)), shown);

/** Pixels whose middle is to the left of a place. One whose middle an edge meets is to the right of that edge. */
const before = place => ceil((place - MIDDLE) / PLACES);
/** The place of the middle of a pixel. */
const middleOf = pixel => pixel * PLACES + MIDDLE;
/** How far a place is from the middle of the nearest pixel. */
const fromMiddle = place => Math.abs(place - middleOf(round((place - MIDDLE) / PLACES)));

/**
 * Cuts outlines at clips of whole pixels, and leaves every pixel inside or outside as it was. A device with a clip of
 * its own rasters all of the outline. Here what is left of it has corners at the clip, and the device can only have them
 * on its places, which turns a slanting side a little: a pixel whose middle is next to that side could change over. A
 * side that would lose one is bent, by a place at most, so that it passes that middle where it did.
 */
export function createCutter() {
  // The outline as it was, in places, and what is left of it. `side` is the side of the first outline that leaves a
  // corner, or -1 along the clip, and `cut` tells that the corner is where a side meets the clip.
  const size = 64,
    outline = () => ({ x: new Float64Array(size), y: new Float64Array(size), side: [], cut: [] }),
    firstX = new Float64Array(size),
    firstY = new Float64Array(size);
  let made = outline(),
    spare = outline(),
    order = [];
  let corners = 0;
  let wanted = new Int32Array(1024);

  /** The ends of a side, from top to bottom, or from left to right if it is level: both ways give the same cuts. */
  function ends(side) {
    const p = side,
      q = (side + 1) % corners;
    return firstY[p] < firstY[q] || (firstY[p] === firstY[q] && firstX[p] <= firstX[q]) ? [p, q] : [q, p];
  }

  function add(to, count, x, y, side, cut) {
    to.x[count] = x;
    to.y[count] = y;
    to.side[count] = side;
    to.cut[count] = cut;
  }

  /** Keeps the part on one side of an edge of the clip: `way` is 1 to keep what is past `limit` and -1 before it. */
  function halve(count, upright, limit, way) {
    const { x, y, side, cut } = made,
      along = upright ? x : y;
    let left = 0;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count,
        here = way * (along[i] - limit),
        there = way * (along[j] - limit);
      if (here >= 0) add(spare, left++, x[i], y[i], side[i], cut[i]);
      if (here >= 0 === there >= 0) continue;
      // Along the clip one of the two stays the same. A side is cut where it was, not where it was cut before.
      let across = upright ? y[i] : x[i];
      if (side[i] >= 0) {
        const [p, q] = ends(side[i]);
        across = upright
          ? firstY[p] + ((limit - firstX[p]) * (firstY[q] - firstY[p])) / (firstX[q] - firstX[p])
          : firstX[p] + ((limit - firstY[p]) * (firstX[q] - firstX[p])) / (firstY[q] - firstY[p]);
      }
      add(spare, left++, upright ? limit : across, upright ? across : limit, there >= 0 ? side[i] : -1, side[i] >= 0);
    }
    [made, spare] = [spare, made];
    return left;
  }

  /**
   * Puts the side from corner `i` to corner `j`, which the clip cut, on places. Returns the places between them that it
   * is bent at, from `i` to `j`.
   */
  function settle(i, j, clip) {
    const { x, y } = made,
      [p, q] = ends(made.side[i]),
      isDown = y[i] < y[j] || (y[i] === y[j] && x[i] <= x[j]),
      [top, bottom] = isDown ? [i, j] : [j, i],
      start = { x: round(x[top]), y: round(y[top]) },
      end = { x: round(x[bottom]), y: round(y[bottom]) },
      across = firstX[q] - firstX[p],
      down = firstY[q] - firstY[p],
      bends = [];
    // A row whose middle is past a cut stays past it.
    if (start.y > y[top] && fromMiddle(start.y) === 0) start.y--;
    if (end.y < y[bottom] && fromMiddle(end.y) === 0) end.y++;
    if (across !== 0 && down !== 0) {
      const from = max(clip.y0, before(start.y)),
        to = min(clip.y1, before(end.y + 1)),
        kept = pixel => min(max(pixel, clip.x0), clip.x1),
        pixelAt = at => ceil(((firstX[p] - MIDDLE) * down + (at - firstY[p]) * across) / (PLACES * down));
      if (to - from > wanted.length) wanted = new Int32Array(to - from + 1024);
      for (let row = from; row < to; row++) wanted[row - from] = kept(pixelAt(middleOf(row)));
      const isKept = (a, b) => {
        const high = b.y - a.y,
          wide = b.x - a.x,
          last = min(to, before(b.y + 1));
        for (let row = max(from, before(a.y)); row < last; row++) {
          const at = middleOf(row) - a.y,
            pixel = high === 0 ? before(a.x) : ceil(((a.x - MIDDLE) * high + at * wide) / (PLACES * high));
          if (kept(pixel) !== wanted[row - from]) return false;
        }
        return true;
      };
      if (!isKept(start, end)) {
        // Bent within a place of where it was in the first row and in the last one, and in each where it passes a middle
        // as near as that, the side keeps every pixel. Few of these bends are needed.
        const stops = [start],
          first = before(start.y + 1),
          last = before(end.y) - 1;
        for (let row = first; row <= last; row++) {
          const at = middleOf(row),
            was = firstX[p] + ((at - firstY[p]) * across) / down;
          if (row > first && row < last && fromMiddle(was) > 1.001) continue;
          const near = round(was) + sign(pixelAt(at) - before(round(was)));
          stops.push({ x: min(max(near, clip.x0 * PLACES), clip.x1 * PLACES), y: at });
        }
        stops.push(end);
        for (let k = 0; k < stops.length - 1; ) {
          let next = stops.length - 1;
          while (next > k + 1 && !isKept(stops[k], stops[next])) next = (k + next) >> 1;
          k = next;
          if (k < stops.length - 1) bends.push(stops[k]);
        }
      }
    }
    [x[top], y[top], x[bottom], y[bottom]] = [start.x, start.y, end.x, end.y];
    return isDown ? bends : bends.reverse();
  }

  /**
   * Splits what is left into triangles that go around as it does. Between straight sides the triangles of a fan do. A
   * bent side may lie a little inside of the line between its ends, where a fan would fill what is outside.
   */
  function split(count, isBent) {
    order = [];
    if (!isBent) {
      for (let i = 2; i < count; i++) order.push(0, i - 1, i);
      return;
    }
    const { x, y } = made,
      turn = (a, b, c) => (x[b] - x[a]) * (y[c] - y[a]) - (x[c] - x[a]) * (y[b] - y[a]),
      isSame = (a, b) => x[a] === x[b] && y[a] === y[b],
      ring = Array.from({ length: count }, (_, i) => i);
    let area = 0;
    for (let i = 2; i < count; i++) area += turn(0, i - 1, i);
    const way = sign(area);
    while (ring.length > 2) {
      const at = ring.findIndex((b, i) => {
        const a = ring.at(i - 1),
          c = ring[(i + 1) % ring.length],
          here = way * turn(a, b, c),
          isOutside = d =>
            isSame(d, a) ||
            isSame(d, b) ||
            isSame(d, c) ||
            way * turn(a, b, d) < 0 ||
            way * turn(b, c, d) < 0 ||
            way * turn(c, a, d) < 0;
        return here === 0 || (here > 0 && ring.every(isOutside));
      });
      if (at < 0) return;
      const a = ring.at(at - 1),
        b = ring[at],
        c = ring[(at + 1) % ring.length];
      if (turn(a, b, c) !== 0) order.push(a, b, c);
      ring.splice(at, 1);
    }
  }

  return {
    /** The places of the corners that the last cut left. */
    get x() {
      return made.x;
    },
    get y() {
      return made.y;
    },
    /** The corners of the triangles it left, three by three. */
    get order() {
      return order;
    },
    /** Cuts the convex outline with `count` corners at `x` and `y`, in places. Returns how many corners are left. */
    cut(count, x, y, clip) {
      corners = count;
      order = [];
      for (let i = 0; i < count; i++) {
        firstX[i] = x[i];
        firstY[i] = y[i];
        add(made, i, x[i], y[i], i, false);
      }
      let left = halve(count, true, clip.x0 * PLACES, 1);
      if (left > 2) left = halve(left, true, clip.x1 * PLACES, -1);
      if (left > 2) left = halve(left, false, clip.y0 * PLACES, 1);
      if (left > 2) left = halve(left, false, clip.y1 * PLACES, -1);
      if (left < 3) return 0;
      const bent = [];
      let more = 0;
      for (let i = 0; i < left; i++) {
        const j = (i + 1) % left;
        if (made.side[i] < 0 || !(made.cut[i] || made.cut[j])) continue;
        bent[i] = settle(i, j, clip);
        more += bent[i].length;
      }
      if (more > 0 && left + more <= size) {
        let all = 0;
        for (let i = 0; i < left; i++) {
          add(spare, all++, made.x[i], made.y[i], -1, false);
          for (const stop of bent[i] ?? []) add(spare, all++, stop.x, stop.y, -1, false);
        }
        [made, spare] = [spare, made];
        left = all;
      } else more = 0;
      split(left, more > 0);
      return left;
    }
  };
}
