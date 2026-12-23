// SPDX-License-Identifier: Apache-2.0
/**
 * Where a shape shows the same column or row of pixels over and over. The dimmed screen under a popup is one colour all
 * over, a sky is one colour from side to side, and a panel is plain between its round corners. One column or row can
 * stand for all of them, so that a shape as large as the screen takes a few pixels and not megabytes.
 */
const FILL = 1,
  GRADIENT = 2,
  STROKE = 3;
/** A run of fewer equal columns or rows is kept as it is. */
const SHORT = 16;
/** Smaller shapes are only taken apart when a single pixel stands for all of them. */
const WORTH = 256 * 256;
const MOST_CELLS = 36;
/** Commands in the paths of a shape that is looked at. One with more is no plain panel. */
const MOST_COMMANDS = 1024;
/** A rectangle: one corner, then four lines. */
const RECTANGLE = 5;

/** Calls `line` and `curve` for the edges of a path. Returns false for a path that is not understood. */
function walk({ type, $commands: commands, $data: data }, line, curve) {
  if (!commands || !data || !data.every(Number.isFinite)) return false;
  let x,
    y,
    startX,
    startY,
    at = 0;
  // A fill closes each of its outlines.
  const close = () => {
    if (type !== STROKE && x !== undefined) line(x, y, startX, startY);
  };
  for (const command of commands) {
    if (command === 1) {
      close();
      x = startX = data[at++];
      y = startY = data[at++];
      continue;
    }
    if (x === undefined || !(command >= 2 && command <= 4)) return false;
    const points = [x, y];
    for (let i = 1; i < command; i++) points.push(data[at++], data[at++]);
    if (command === 2) line(...points);
    else curve(points);
    [x, y] = points.slice(-2);
  }
  close();
  return true;
}

/** Splits an axis of `size` pixels at the runs in which nothing changes. `busy` has the stretches where it may. */
function split(busy, size) {
  const parts = [],
    within = value => Math.min(Math.max(value, 0), size);
  let taken = 0,
    end = 0;
  const add = (from, to, flat) => {
    if (to > from) parts.push({ from, to, flat });
  };
  const run = (from, to) => {
    // A linear read takes in the next pixel on either side, so the run starts and ends one later and earlier.
    const first = from === 0 ? 0 : from + 1,
      last = to === size ? size : to - 1;
    if (last - first < SHORT && !(first === 0 && last === size)) return;
    add(taken, first, false);
    add(first, last, true);
    taken = last;
  };
  for (const [from, to] of busy.sort((one, other) => one[0] - other[0])) {
    const start = within(from);
    if (start > end) run(end, start);
    end = Math.max(end, within(to));
  }
  if (size > end) run(end, size);
  add(taken, size, false);
  return parts;
}

const texels = parts => parts.reduce((sum, { from, to, flat }) => sum + (flat ? 1 : to - from), 0);

/**
 * The columns and rows of a drawing of `width` by `height` pixels, in runs: `across` and `down`, each a list of
 * `{ from, to, flat }`. A point of the paths lands on the pixel `x * kx + dx, y * ky + dy`. Undefined for a drawing that
 * would not get much smaller.
 */
export function repeatsOf(paths, { kx, ky, dx, dy }, width, height) {
  const across = [],
    down = [],
    commands = paths.reduce((sum, { $commands }) => sum + ($commands?.length ?? Infinity), 0);
  if (commands > (width * height < WORTH ? RECTANGLE : MOST_COMMANDS)) return undefined;
  for (const path of paths) {
    const { type } = path;
    if (type !== FILL && type !== GRADIENT && type !== STROKE) return undefined;
    let more = 0,
      shift = 0;
    if (type === STROKE) {
      if (path.lineDash?.length > 0) return undefined;
      // A joint reaches as far as its miter. The classic renderer moves lines of one and three units by half a unit.
      more = (path.lineWidth * Math.max(path.miterLimit || 0, 2)) / 2;
      if (path.lineWidth === 1 || path.lineWidth === 3) shift = 0.5;
    }
    const mark = (busy, one, other, k, d) => {
      const from = Math.min(one, other),
        to = Math.max(one, other),
        ends = [(from + shift) * k + d, (to + shift) * k + d].sort((p, q) => p - q),
        reach = Math.abs(more * k);
      const even = value => reach === 0 && Math.abs(value - Math.round(value)) < 1e-6;
      busy.push([
        even(ends[0]) ? Math.round(ends[0]) : Math.floor(ends[0] - reach) - 1,
        even(ends[1]) ? Math.round(ends[1]) : Math.ceil(ends[1] + reach) + 1
      ]);
    };
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const meet = points => {
      for (let i = 0; i < points.length; i += 2) {
        box[0] = Math.min(box[0], points[i]);
        box[1] = Math.min(box[1], points[i + 1]);
        box[2] = Math.max(box[2], points[i]);
        box[3] = Math.max(box[3], points[i + 1]);
      }
    };
    const understood = walk(
      path,
      (x0, y0, x1, y1) => {
        meet([x0, y0, x1, y1]);
        if (y0 === y1) {
          mark(across, x0, x0, kx, dx);
          mark(across, x1, x1, kx, dx);
        } else mark(across, x0, x1, kx, dx);
        if (x0 === x1) {
          mark(down, y0, y0, ky, dy);
          mark(down, y1, y1, ky, dy);
        } else mark(down, y0, y1, ky, dy);
      },
      points => {
        meet(points);
        const xs = points.filter((_, i) => i % 2 === 0),
          ys = points.filter((_, i) => i % 2 === 1);
        mark(across, Math.min(...xs), Math.max(...xs), kx, dx);
        mark(down, Math.min(...ys), Math.max(...ys), ky, dy);
      }
    );
    if (!understood) return undefined;
    if (type === GRADIENT && box[2] >= box[0]) {
      // The colour of a linear gradient stays the same along the second axis of its matrix.
      const { c = 0, d = 0 } = path.matrix ?? {},
        linear = path.gradientType === 'linear' && (c !== 0 || d !== 0);
      if (!(linear && Math.abs(d) <= 1e-9 * Math.abs(c))) mark(across, box[0], box[2], kx, dx);
      if (!(linear && Math.abs(c) <= 1e-9 * Math.abs(d))) mark(down, box[1], box[3], ky, dy);
    }
  }
  const columns = split(across, width),
    rows = split(down, height),
    cells = columns.length * rows.length;
  if (cells > MOST_CELLS || texels(columns) * texels(rows) * 4 > width * height) return undefined;
  if (cells > 1 && width * height < WORTH) return undefined;
  return { across: columns, down: rows };
}

/** The colour, as a canvas takes it, of a drawing that is one filled rectangle and nothing else. */
export function onlyColour(paths) {
  if (paths.length !== 1 || paths[0].type !== FILL) return undefined;
  const { $commands: commands, fillColor, fillAlpha } = paths[0];
  if (commands.length !== RECTANGLE || !commands.every((command, i) => command === (i === 0 ? 1 : 2))) return undefined;
  if (!Number.isFinite(fillColor) || !Number.isFinite(fillAlpha)) return undefined;
  return `rgba(${fillColor >> 16},${(fillColor >> 8) & 255},${fillColor & 255},${fillAlpha})`;
}

/**
 * The cells of a drawing taken apart, none longer than `most` pixels: each a part of it, `left`, `top`, `across` and
 * `down`, and how many pixels a picture of it takes, `width` and `height`.
 */
export function cellsOf(repeats, most) {
  const cut = parts =>
    parts.flatMap(({ from, to, flat }) => {
      if (flat) return [{ from, to, size: 1 }];
      const pieces = [];
      for (let at = from; at < to; at += most) pieces.push({ from: at, to: Math.min(at + most, to) });
      return pieces.map(piece => ({ ...piece, size: piece.to - piece.from }));
    });
  const columns = cut(repeats.across);
  return cut(repeats.down).flatMap(row =>
    columns.map(column => ({
      left: column.from,
      top: row.from,
      across: column.to - column.from,
      down: row.to - row.from,
      width: column.size,
      height: row.size
    }))
  );
}
