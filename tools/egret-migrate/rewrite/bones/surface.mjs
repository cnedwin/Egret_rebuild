// SPDX-License-Identifier: Apache-2.0
// A surface is a bone that bends what hangs on it: a grid of points over the square from -200 to 200. Each cell of the
// grid falls into two triangles, and a place on the surface goes where the triangle under it goes. Around the square lies
// a rim of long cells as far as 1000, whose outer points go with the surface as a whole, as does all that lies beyond.

import { apply, multiply } from './matrix.mjs';

const INNER = 200,
  OUTER = 1000;

/** The matrix that takes the point (x, y) to `a`, the one `w` to its right to `b` and the one `h` below it to `c`. */
const taking = (x, y, w, h, a, b, c) => {
  const m = [(b[0] - a[0]) / w, (b[1] - a[1]) / w, (c[0] - a[0]) / h, (c[1] - a[1]) / h];
  return [...m, a[0] - m[0] * x - m[2] * y, a[1] - m[1] * x - m[3] * y];
};

/**
 * The matrix of a surface as a whole. `points` are the places of its grid, row by row, as pairs of numbers. What it
 * returns has `on(x, y)` besides, which gives the matrix for one place on the surface.
 */
export function bend({ across, down }, points) {
  const point = (column, row) => {
      const i = (row * (across + 1) + column) * 2;
      return [points[i], points[i + 1]];
    },
    between = list => [0, 1].map(k => list.reduce((sum, p) => sum + p[k], 0) / list.length);
  const [left, right, low, far] = [point(0, 0), point(across, 0), point(0, down), point(across, down)],
    whole = taking(0, 0, INNER, INNER, between([left, right, low, far]), between([right, far]), between([low, far]));
  /** The strip that a number lies in, from -1 for the rim before the grid to `count` for the one behind it. */
  const strip = (v, count) =>
    v < -INNER ? -1 : v >= INNER ? count : Math.min(count - 1, Math.floor(((v + INNER) * count) / (2 * INNER)));
  const edge = (i, count) => (i < 0 ? -OUTER : i > count ? OUTER : (i * 2 * INNER) / count - INNER);
  whole.on = (x, y) => {
    const i = strip(x, across),
      j = strip(y, down),
      aside = i < 0 || i === across,
      above = j < 0 || j === down;
    if ((aside && above) || Math.max(Math.abs(x), Math.abs(y)) > OUTER) return whole;
    const [x0, x1, y0, y1] = [edge(i, across), edge(i + 1, across), edge(j, down), edge(j + 1, down)],
      corner = (column, row) =>
        column < 0 || column > across || row < 0 || row > down
          ? apply(whole, edge(column, across), edge(row, down))
          : point(column, row);
    // The line from the upper right to the lower left corner parts the two triangles.
    return y > y0 + ((y1 - y0) * (x1 - x)) / (x1 - x0)
      ? taking(x1, y1, x0 - x1, y0 - y1, corner(i + 1, j + 1), corner(i, j + 1), corner(i + 1, j))
      : taking(x0, y0, x1 - x0, y1 - y0, corner(i, j), corner(i + 1, j), corner(i, j + 1));
  };
  return whole;
}
/** The surfaces of an armature in the space of the bone that each lies on. `added` is what a clip adds to their points. */
export function sheetsOf(bones, added = null) {
  const sheets = [];
  bones.forEach(({ grid, parent }, i) => {
    if (!grid) return;
    const own = added?.get(i),
      points = [];
    for (let k = 0; k < grid.points.length; k += 2) {
      const [x, y] = [grid.points[k] + (own?.[k] ?? 0), grid.points[k + 1] + (own?.[k + 1] ?? 0)];
      // A surface on another one goes with it point by point.
      points.push(...(sheets[parent] ? apply(under(sheets[parent], x, y), x, y) : [x, y]));
    }
    sheets[i] = bend(grid, points);
  });
  return sheets;
}
/** A surface as it is when the bone below it stands at `matrix`. */
export const laidOn = (matrix, sheet) =>
  Object.assign(multiply(matrix, sheet), { on: (x, y) => multiply(matrix, sheet.on(x, y)) });
/** The matrix that a bone gives to a place on it. Only a surface has one for each. */
export const under = (matrix, x, y) => matrix.on?.(x, y) ?? matrix;
