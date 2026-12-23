// SPDX-License-Identifier: Apache-2.0
/** A device puts a corner of a triangle on one of so many places along a pixel. */
export const PLACES = 256;
const MIDDLE = PLACES / 2;
/** How far a cut may be moved, in places, nearest first. */
const MOVES = [0, 1, -1, 2, -2];
/** A cut slides along the edge of the clip it is on: down a side of it, or across its top or bottom. */
const DOWN = 1,
  ACROSS = 2;
const { ceil, fround, max, min, round } = Math;

// The shader of the classic renderer turns a corner into a share of the stage, and the device turns that into pixels,
// both in single precision.
const pixels = (share, half) => fround(fround(share * half) + half);
/** The place across where the device has a corner of the classic renderer. `half` is half the width of the stage. */
export const columnOf = (x, half) => round(pixels(fround(fround(x) * fround(1 / half) - 1), half) * PLACES);
/** The place down where the device has it, whose rows count from the bottom. `half` is half the height of the stage. */
export const rowOf = (y, half) =>
  2 * half * PLACES - round(pixels(fround(1 - fround(y) * fround(1 / half)), half) * PLACES);

/** Pixels whose middle is to the left of a place. One whose middle an edge meets is to the right of that edge. */
const before = place => ceil((place - MIDDLE) / PLACES);

/**
 * Cuts outlines at clips of whole pixels, and leaves every pixel inside or outside as it was. A device with a clip of
 * its own rasters all of the outline. Here what is left of it has corners at the clip, and the device can only have them
 * on its places, which turns a slanting side a little: a pixel whose middle is next to that side could change over. A
 * cut therefore goes to the place, of those next to it, that keeps the pixels along its side.
 */
export function createCutter() {
  // The outline as it was, in places, and what is left of it. `side` is the side of the first outline that leaves a
  // corner, or -1 along the clip, and `slide` is the way a cut may be moved.
  const size = 16,
    firstX = new Float64Array(size),
    firstY = new Float64Array(size);
  let made = { x: new Float64Array(size), y: new Float64Array(size), side: [], slide: [] },
    spare = { x: new Float64Array(size), y: new Float64Array(size), side: [], slide: [] };
  let corners = 0;
  let wanted = new Int32Array(1024);

  /** The ends of a side, from top to bottom, or from left to right if it is level: both ways give the same cuts. */
  function ends(side) {
    const p = side,
      q = (side + 1) % corners;
    return firstY[p] < firstY[q] || (firstY[p] === firstY[q] && firstX[p] <= firstX[q]) ? [p, q] : [q, p];
  }

  function add(to, count, x, y, side, slide) {
    to.x[count] = x;
    to.y[count] = y;
    to.side[count] = side;
    to.slide[count] = slide;
  }

  /** Keeps the part on one side of an edge of the clip: `sign` is 1 to keep what is past `limit` and -1 before it. */
  function halve(count, upright, limit, sign) {
    const { x, y, side, slide } = made,
      along = upright ? x : y;
    let left = 0;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count,
        here = sign * (along[i] - limit),
        there = sign * (along[j] - limit);
      if (here >= 0) add(spare, left++, x[i], y[i], side[i], slide[i]);
      if (here >= 0 === there >= 0) continue;
      // Along the clip one of the two stays the same. A side is cut where it was, not where it was cut before.
      let across = upright ? y[i] : x[i];
      if (side[i] >= 0) {
        const [p, q] = ends(side[i]);
        across = upright
          ? firstY[p] + ((limit - firstX[p]) * (firstY[q] - firstY[p])) / (firstX[q] - firstX[p])
          : firstX[p] + ((limit - firstY[p]) * (firstX[q] - firstX[p])) / (firstY[q] - firstY[p]);
      }
      const goes = side[i] >= 0 ? (upright ? DOWN : ACROSS) : 0;
      add(spare, left++, upright ? limit : across, upright ? across : limit, there >= 0 ? side[i] : -1, goes);
    }
    const swap = made;
    made = spare;
    spare = swap;
    return left;
  }

  /** Puts the cuts of the side from corner `i` to corner `j` on places. */
  function settle(i, j, clip) {
    const [p, q] = ends(made.side[i]),
      { x, y, slide } = made;
    let top = i,
      bottom = j;
    if (y[j] < y[i] || (y[j] === y[i] && x[j] < x[i])) {
      top = j;
      bottom = i;
    }
    const across = firstX[q] - firstX[p],
      down = firstY[q] - firstY[p];
    const topX = round(x[top]),
      topY = round(y[top]),
      bottomX = round(x[bottom]),
      bottomY = round(y[bottom]);
    let best = Infinity,
      choice = [topX, topY, bottomX, bottomY];
    if (across !== 0 && down !== 0) {
      const from = max(clip.y0, before(firstY[p])),
        to = min(clip.y1, before(firstY[q]));
      if (to - from > wanted.length) wanted = new Int32Array(to - from + 1024);
      const kept = pixel => min(max(pixel, clip.x0), clip.x1);
      for (let row = from; row < to; row++) {
        const at = row * PLACES + MIDDLE - firstY[p];
        wanted[row - from] = kept(ceil(((firstX[p] - MIDDLE) * down + at * across) / (PLACES * down)));
      }
      const misses = (sx, sy, ex, ey) => {
        const high = ey - sy,
          wide = ex - sx;
        let count = 0;
        for (let row = from; row < to && count < best; row++) {
          const at = row * PLACES + MIDDLE;
          const pixel =
            at <= sy
              ? before(sx)
              : at >= ey
                ? before(ex)
                : ceil(((sx - MIDDLE) * high + (at - sy) * wide) / (PLACES * high));
          count += Math.abs(kept(pixel) - wanted[row - from]);
        }
        return count;
      };
      const inside = (px, py) =>
        px >= clip.x0 * PLACES && px <= clip.x1 * PLACES && py >= clip.y0 * PLACES && py <= clip.y1 * PLACES;
      search: for (const one of slide[top] === 0 ? [0] : MOVES)
        for (const other of slide[bottom] === 0 ? [0] : MOVES) {
          const sx = topX + (slide[top] === ACROSS ? one : 0),
            sy = topY + (slide[top] === DOWN ? one : 0),
            ex = bottomX + (slide[bottom] === ACROSS ? other : 0),
            ey = bottomY + (slide[bottom] === DOWN ? other : 0);
          if ((one !== 0 && !inside(sx, sy)) || (other !== 0 && !inside(ex, ey))) continue;
          const count = misses(sx, sy, ex, ey);
          if (count < best) {
            best = count;
            choice = [sx, sy, ex, ey];
          }
          if (best === 0) break search;
        }
    }
    [x[top], y[top], x[bottom], y[bottom]] = choice;
  }

  return {
    /** The places of the corners that the last cut left. */
    get x() {
      return made.x;
    },
    get y() {
      return made.y;
    },
    /** Cuts the convex outline with `count` corners at `x` and `y`, in places. Returns how many corners are left. */
    cut(count, x, y, clip) {
      corners = count;
      for (let i = 0; i < count; i++) {
        firstX[i] = x[i];
        firstY[i] = y[i];
        add(made, i, x[i], y[i], i, 0);
      }
      let left = halve(count, true, clip.x0 * PLACES, 1);
      if (left > 2) left = halve(left, true, clip.x1 * PLACES, -1);
      if (left > 2) left = halve(left, false, clip.y0 * PLACES, 1);
      if (left > 2) left = halve(left, false, clip.y1 * PLACES, -1);
      if (left < 3) return 0;
      for (let i = 0; i < left; i++) {
        const j = (i + 1) % left;
        if (made.side[i] >= 0 && (made.slide[i] !== 0 || made.slide[j] !== 0)) settle(i, j, clip);
      }
      return left;
    }
  };
}
