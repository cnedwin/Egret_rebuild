// SPDX-License-Identifier: Apache-2.0
// The paths of a canvas: lines and curves become polygons of the pixels that they are drawn on, a stroke becomes the
// polygons of its line, and a scan of those tells how much of every pixel they cover.

const TAU = Math.PI * 2;
/** How far, in pixels, the straight pieces of a curve may be from it. */
const NEAR = 0.02;

export const IDENTITY = [1, 0, 0, 1, 0, 0];
/** What `inner` does first and `outer` then. */
export const multiply = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f
];
/** The matrix that undoes one, or undefined for one that leaves no area. */
export function invert([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  if (!Number.isFinite(1 / det)) return undefined;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
const angleSteps = (radius, sweep) =>
  Math.max(1, Math.ceil(Math.abs(sweep) / (radius > NEAR ? 2 * Math.acos(1 - NEAR / radius) : TAU)));

/**
 * Lines as they are drawn, in pixels: a list of points for each, `x, y, x, y, …`, with `closed`. The points of a call are
 * put through `matrix` when it is made, as a canvas does.
 */
export class Outline {
  matrix = IDENTITY;
  lines = [];
  #line;
  /** Where the next line starts after one has been closed. */
  #again;
  #x(x, y) {
    return this.matrix[0] * x + this.matrix[2] * y + this.matrix[4];
  }
  #y(x, y) {
    return this.matrix[1] * x + this.matrix[3] * y + this.matrix[5];
  }
  #begin(x, y) {
    this.#line = [x, y];
    this.#line.closed = false;
    this.lines.push(this.#line);
  }
  /** The line that goes on, which starts at a place if there is none. */
  #going(x, y) {
    if (!this.#line) {
      if (this.#again) this.#begin(...this.#again);
      else this.#begin(this.#x(x, y), this.#y(x, y));
    }
    return this.#line;
  }
  moveTo(x, y) {
    if (Number.isFinite(x + y)) this.#begin(this.#x(x, y), this.#y(x, y));
  }
  lineTo(x, y) {
    if (Number.isFinite(x + y)) this.#going(x, y).push(this.#x(x, y), this.#y(x, y));
  }
  closePath() {
    const line = this.#line;
    if (!line) return;
    line.closed = true;
    this.#again = [line[0], line[1]];
    this.#line = undefined;
  }
  quadraticCurveTo(cx, cy, x, y) {
    if (!Number.isFinite(cx + cy + x + y)) return;
    const line = this.#going(cx, cy),
      [a, b] = line.slice(-2),
      [p, q, u, v] = [this.#x(cx, cy), this.#y(cx, cy), this.#x(x, y), this.#y(x, y)],
      steps = Math.ceil(Math.sqrt(Math.hypot(a - 2 * p + u, b - 2 * q + v) / (4 * NEAR))) || 1;
    for (let i = 1; i < steps; i++) {
      const t = i / steps,
        s = 1 - t;
      line.push(a * s * s + 2 * p * s * t + u * t * t, b * s * s + 2 * q * s * t + v * t * t);
    }
    line.push(u, v);
  }
  bezierCurveTo(cx, cy, dx, dy, x, y) {
    if (!Number.isFinite(cx + cy + dx + dy + x + y)) return;
    const line = this.#going(cx, cy),
      [a, b] = line.slice(-2),
      [p, q, r, z] = [this.#x(cx, cy), this.#y(cx, cy), this.#x(dx, dy), this.#y(dx, dy)],
      [u, v] = [this.#x(x, y), this.#y(x, y)],
      bend = Math.max(Math.hypot(a - 2 * p + r, b - 2 * q + z), Math.hypot(p - 2 * r + u, q - 2 * z + v)),
      steps = Math.ceil(Math.sqrt((0.75 * bend) / NEAR)) || 1;
    for (let i = 1; i < steps; i++) {
      const t = i / steps,
        s = 1 - t,
        [j, k, l, m] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
      line.push(a * j + p * k + r * l + u * m, b * j + q * k + z * l + v * m);
    }
    line.push(u, v);
  }
  arc(x, y, radius, start, end, backwards) {
    this.ellipse(x, y, radius, radius, 0, start, end, backwards);
  }
  ellipse(x, y, rx, ry, rotation, start, end, backwards = false) {
    if (!Number.isFinite(x + y + rx + ry + rotation + start + end)) return;
    if (rx < 0 || ry < 0) throw Object.assign(new Error('The radius is negative'), { name: 'IndexSizeError' });
    const way = backwards ? -1 : 1,
      turn = (end - start) * way,
      sweep = (turn >= TAU ? TAU : ((turn % TAU) + TAU) % TAU) * way,
      [cos, sin] = [Math.cos(rotation), Math.sin(rotation)],
      [a, b, c, d] = this.matrix,
      steps = angleSteps(Math.max(rx, ry) * Math.sqrt(Math.max(a * a + b * b, c * c + d * d)), sweep);
    for (let i = 0; i <= steps; i++) {
      const angle = start + (sweep * i) / steps,
        [u, v] = [rx * Math.cos(angle), ry * Math.sin(angle)];
      this.lineTo(x + u * cos - v * sin, y + u * sin + v * cos);
    }
  }
  arcTo(cx, cy, x, y, radius) {
    if (!Number.isFinite(cx + cy + x + y + radius)) return;
    if (radius < 0) throw Object.assign(new Error('The radius is negative'), { name: 'IndexSizeError' });
    const line = this.#going(cx, cy),
      back = invert(this.matrix);
    if (!back) return;
    const [px, py] = line.slice(-2),
      [ax, ay] = [back[0] * px + back[2] * py + back[4] - cx, back[1] * px + back[3] * py + back[5] - cy],
      [bx, by] = [x - cx, y - cy],
      [la, lb] = [Math.hypot(ax, ay), Math.hypot(bx, by)],
      cross = (ax * by - ay * bx) / (la * lb),
      dot = (ax * bx + ay * by) / (la * lb);
    if (!(radius > 0 && Math.abs(cross) > 1e-9)) {
      this.lineTo(cx, cy);
      return;
    }
    // The circle touches both lines as far from the corner as this.
    const far = (radius * (1 + dot)) / Math.abs(cross),
      [sx, sy] = [cx + (ax / la) * far, cy + (ay / la) * far],
      side = cross > 0 ? 1 : -1,
      [ox, oy] = [sx + (-ay / la) * radius * side, sy + (ax / la) * radius * side],
      [ex, ey] = [cx + (bx / lb) * far, cy + (by / lb) * far];
    this.lineTo(sx, sy);
    this.arc(ox, oy, radius, Math.atan2(sy - oy, sx - ox), Math.atan2(ey - oy, ex - ox), side > 0);
  }
  rect(x, y, width, height) {
    if (!Number.isFinite(x + y + width + height)) return;
    this.moveTo(x, y);
    this.lineTo(x + width, y);
    this.lineTo(x + width, y + height);
    this.lineTo(x, y + height);
    this.closePath();
  }
  roundRect(x, y, width, height, radii = 0) {
    if (!Number.isFinite(x + y + width + height)) return;
    const given = (Array.isArray(radii) ? radii : [radii]).map(r => (typeof r === 'object' ? [r.x, r.y] : [+r, +r]));
    if (given.length < 1 || given.length > 4 || given.flat().some(r => r < 0))
      throw new RangeError('roundRect takes one to four radii, none of them negative');
    const [first, second = first, third = first, fourth = second] = given;
    // Corners are named from the top left, whichever way the box is drawn.
    let corners = [first, second, third, fourth];
    if (width < 0) {
      corners = [corners[1], corners[0], corners[3], corners[2]];
      x += width;
      width = -width;
    }
    if (height < 0) {
      corners = [corners[3], corners[2], corners[1], corners[0]];
      y += height;
      height = -height;
    }
    const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = corners,
      fit = Math.min(1, width / (ax + bx), width / (cx + dx), height / (ay + dy), height / (by + cy)),
      s = Number.isFinite(fit) ? fit : 1,
      quarter = Math.PI / 2;
    this.moveTo(x + ax * s, y);
    this.lineTo(x + width - bx * s, y);
    this.ellipse(x + width - bx * s, y + by * s, bx * s, by * s, 0, -quarter, 0);
    this.lineTo(x + width, y + height - cy * s);
    this.ellipse(x + width - cx * s, y + height - cy * s, cx * s, cy * s, 0, 0, quarter);
    this.lineTo(x + dx * s, y + height);
    this.ellipse(x + dx * s, y + height - dy * s, dx * s, dy * s, 0, quarter, Math.PI);
    this.lineTo(x, y + ay * s);
    this.ellipse(x + ax * s, y + ay * s, ax * s, ay * s, 0, Math.PI, Math.PI + quarter);
    this.closePath();
  }
}

const CALLS = [
  'moveTo',
  'lineTo',
  'closePath',
  'quadraticCurveTo',
  'bezierCurveTo',
  'arc',
  'ellipse',
  'arcTo',
  'rect',
  'roundRect'
];

/** A path that is kept, and drawn wherever the canvas is then. It takes the calls of a canvas or an SVG path. */
export class Path2D {
  calls = [];
  constructor(from) {
    if (from instanceof Path2D) this.calls.push(...from.calls);
    else if (from !== undefined) readSvg(String(from), this);
  }
  addPath(path, transform) {
    const { a = 1, b = 0, c = 0, d = 1, e = 0, f = 0 } = transform ?? {};
    this.calls.push(['addPath', new Path2D(path), [a, b, c, d, e, f]]);
  }
  /** Draws it through the matrix of an outline. */
  trace(outline) {
    for (const [name, ...values] of this.calls)
      if (name === 'addPath') {
        const { matrix } = outline;
        outline.matrix = multiply(matrix, values[1]);
        values[0].trace(outline);
        outline.matrix = matrix;
      } else outline[name](...values);
  }
}
for (const name of CALLS)
  Path2D.prototype[name] = function (...values) {
    this.calls.push([name, ...values]);
  };

const COUNTS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Reads the commands of an SVG path. What stands after a mistake is left out, as in a page. */
function readSvg(text, path) {
  let at = 0,
    command = '',
    x = 0,
    y = 0,
    startX = 0,
    startY = 0,
    // The last control point of a curve of either kind, for the ones that go on smoothly.
    cubic,
    square;
  const skip = () => {
    while (at < text.length && /[\s,]/.test(text[at])) at++;
  };
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy;
  function read(isFlag) {
    skip();
    if (isFlag) return text[at] === '0' || text[at] === '1' ? Number(text[at++]) : NaN;
    number.lastIndex = at;
    const found = number.exec(text);
    if (!found) return NaN;
    at = number.lastIndex;
    return Number(found[0]);
  }
  while (true) {
    skip();
    if (at >= text.length) return;
    if (/[a-z]/i.test(text[at])) command = text[at++];
    else if (command === '' || /z/i.test(command)) return;
    const kind = command.toLowerCase(),
      isRelative = command === kind;
    if (!Object.hasOwn(COUNTS, kind) || (path.calls.length === 0 && kind !== 'm')) return;
    const values = [];
    for (let i = 0; i < COUNTS[kind]; i++) values.push(read(kind === 'a' && (i === 3 || i === 4)));
    if (values.some(Number.isNaN)) return;
    if (isRelative && kind !== 'a' && kind !== 'h' && kind !== 'v')
      for (let i = 0; i < values.length; i++) values[i] += i % 2 ? y : x;
    let [nextCubic, nextSquare] = [undefined, undefined];
    if (kind === 'z') {
      path.closePath();
      [x, y] = [startX, startY];
    } else if (kind === 'm') {
      path.moveTo(...values);
      [x, y] = [startX, startY] = values;
      // More pairs are lines.
      command = isRelative ? 'l' : 'L';
    } else if (kind === 'h' || kind === 'v') {
      const to = values[0] + (isRelative ? (kind === 'h' ? x : y) : 0);
      if (kind === 'h') x = to;
      else y = to;
      path.lineTo(x, y);
    } else if (kind === 'l') {
      path.lineTo(...values);
      [x, y] = values;
    } else if (kind === 'c' || kind === 's') {
      const [px, py] = cubic ?? [x, y],
        [a, b, c, d, u, v] = kind === 'c' ? values : [2 * x - px, 2 * y - py, ...values];
      path.bezierCurveTo(a, b, c, d, u, v);
      nextCubic = [c, d];
      [x, y] = [u, v];
    } else if (kind === 'q' || kind === 't') {
      const [px, py] = square ?? [x, y],
        [a, b, u, v] = kind === 'q' ? values : [2 * x - px, 2 * y - py, ...values];
      path.quadraticCurveTo(a, b, u, v);
      nextSquare = [a, b];
      [x, y] = [u, v];
    } else {
      const [rx, ry, turn, large, sweep, u, v] = values,
        to = isRelative ? [x + u, y + v] : [u, v];
      svgArc(path, x, y, Math.abs(rx), Math.abs(ry), (turn * Math.PI) / 180, large, sweep, ...to);
      [x, y] = to;
    }
    [cubic, square] = [nextCubic, nextSquare];
  }
}

/** An arc that SVG tells by its ends, which a canvas draws by its middle: the implementation notes of SVG. */
function svgArc(path, x, y, rx, ry, turn, large, sweep, u, v) {
  if (x === u && y === v) return;
  if (!(rx > 0 && ry > 0)) {
    path.lineTo(u, v);
    return;
  }
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)],
    [hx, hy] = [(x - u) / 2, (y - v) / 2],
    [px, py] = [cos * hx + sin * hy, cos * hy - sin * hx],
    grow = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2));
  rx *= grow;
  ry *= grow;
  const rest = Math.max(0, (rx * ry) ** 2 / ((rx * py) ** 2 + (ry * px) ** 2) - 1),
    scale = Math.sqrt(rest) * (large === sweep ? -1 : 1),
    [mx, my] = [(scale * rx * py) / ry, (-scale * ry * px) / rx],
    [cx, cy] = [cos * mx - sin * my + (x + u) / 2, sin * mx + cos * my + (y + v) / 2],
    start = Math.atan2((py - my) / ry, (px - mx) / rx),
    end = Math.atan2((-py - my) / ry, (-px - mx) / rx);
  path.ellipse(cx, cy, rx, ry, turn, start, end, !sweep);
}

/** Cuts a line into its dashes. */
function dashed(line, pattern, offset) {
  const total = pattern.reduce((sum, length) => sum + length, 0),
    result = [];
  let at = ((offset % total) + total) % total,
    index = 0;
  // A dash without length at the very start is a dot of its own.
  while (at > pattern[index] || (at === pattern[index] && at > 0)) {
    at -= pattern[index];
    index = (index + 1) % pattern.length;
  }
  let left = pattern[index] - at,
    dash = index % 2 ? undefined : [line[0], line[1]];
  for (let i = 2; i < line.length; i += 2) {
    const [x, y, u, v] = line.slice(i - 2, i + 2),
      length = Math.hypot(u - x, v - y);
    let gone = 0;
    while (length - gone > left) {
      gone += left;
      const [px, py] = [x + ((u - x) * gone) / length, y + ((v - y) * gone) / length];
      if (dash) {
        dash.push(px, py);
        result.push(dash);
        dash = undefined;
      } else dash = [px, py];
      index = (index + 1) % pattern.length;
      left = pattern[index];
    }
    left -= length - gone;
    dash?.push(u, v);
  }
  if (dash?.length > 2) result.push(dash);
  return result;
}

/**
 * The polygons of a stroke, all drawn the same way round, so that a pixel under several of them is covered once. A line
 * is as wide as the matrix makes it where it is stroked, whatever the matrix was where its points were set.
 */
export function strokeOf(lines, { lineWidth, lineCap, lineJoin, miterLimit, lineDash, lineDashOffset }, matrix) {
  const back = invert(matrix),
    polygons = [];
  if (!back) return polygons;
  const [a, b, c, d, e, f] = matrix,
    r = lineWidth / 2,
    turnSteps = sweep => angleSteps(r * Math.sqrt(Math.max(a * a + b * b, c * c + d * d)), sweep),
    put = points => {
      const polygon = [];
      for (let i = 0; i < points.length; i += 2)
        polygon.push(a * points[i] + c * points[i + 1] + e, b * points[i] + d * points[i + 1] + f);
      polygon.closed = true;
      polygons.push(polygon);
    },
    /** A piece of a disc around a point, from one side of it by an angle on. */
    fan = (x, y, from, sweep) => {
      const points = [x, y],
        steps = turnSteps(sweep);
      for (let i = 0; i <= steps; i++) {
        const angle = from + (sweep * i) / steps;
        points.push(x + r * Math.cos(angle), y + r * Math.sin(angle));
      }
      put(points);
    };
  const draw = (points, closed) => {
    const line = [points[0], points[1]];
    for (let i = 2; i < points.length; i += 2)
      if (Math.hypot(points[i] - line.at(-2), points[i + 1] - line.at(-1)) > 1e-9) line.push(points[i], points[i + 1]);
    if (closed && line.length > 4 && Math.hypot(line[0] - line.at(-2), line[1] - line.at(-1)) <= 1e-9) line.length -= 2;
    const [x, y] = line;
    if (line.length === 2) {
      // A line without length shows its ends alone.
      if (lineCap === 'round') fan(x, y, 0, TAU);
      else if (lineCap === 'square') put([x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r]);
      return;
    }
    const isRing = closed && line.length > 4;
    if (isRing) line.push(x, y);
    const count = line.length / 2 - 1,
      ways = [];
    for (let i = 0; i < count; i++) {
      const [ax, ay, bx, by] = line.slice(i * 2, i * 2 + 4),
        length = Math.hypot(bx - ax, by - ay),
        [dx, dy] = [(bx - ax) / length, (by - ay) / length],
        [nx, ny] = [dy * r, -dx * r];
      ways.push([dx, dy]);
      put([ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny]);
    }
    for (let i = isRing ? 0 : 1; i < count; i++) {
      const [px, py] = ways[i === 0 ? count - 1 : i - 1],
        [qx, qy] = ways[i],
        [vx, vy] = [line[i * 2], line[i * 2 + 1]],
        cross = px * qy - py * qx,
        dot = px * qx + py * qy;
      if (Math.abs(cross) < 1e-9 && dot > 0) continue;
      const side = cross < 0 ? -1 : 1,
        // From the first line to the second on the outer side of the corner, always the same way round.
        [fx, fy, tx, ty] = side > 0 ? [py, -px, qy, -qx] : [-qy, qx, -py, px];
      if (lineJoin === 'round')
        fan(vx, vy, Math.atan2(fy, fx), Math.abs(cross) < 1e-9 ? Math.PI : Math.atan2(Math.abs(cross), dot));
      else {
        const corner = [vx, vy, vx + fx * r, vy + fy * r];
        if (lineJoin === 'miter' && 2 / (1 + dot) <= miterLimit * miterLimit)
          corner.push(vx + ((fx + tx) / (1 + dot)) * r, vy + ((fy + ty) / (1 + dot)) * r);
        put([...corner, vx + tx * r, vy + ty * r]);
      }
    }
    if (isRing || lineCap === 'butt') return;
    const ends = [
      [x, y, -ways[0][0], -ways[0][1]],
      [line.at(-2), line.at(-1), ...ways[count - 1]]
    ];
    for (const [px, py, dx, dy] of ends) {
      const [nx, ny] = [dy * r, -dx * r];
      if (lineCap === 'round') fan(px, py, Math.atan2(ny, nx), Math.PI);
      else
        put([
          px + nx,
          py + ny,
          px + nx + dx * r,
          py + ny + dy * r,
          px - nx + dx * r,
          py - ny + dy * r,
          px - nx,
          py - ny
        ]);
    }
  };
  const dashes = lineDash.length > 0 && lineDash.some(length => length > 0);
  for (const line of lines) {
    if (line.length < 4 && !line.closed) continue;
    const points = [];
    for (let i = 0; i < line.length; i += 2)
      points.push(
        back[0] * line[i] + back[2] * line[i + 1] + back[4],
        back[1] * line[i] + back[3] * line[i + 1] + back[5]
      );
    if (!dashes) draw(points, line.closed);
    else {
      if (line.closed) points.push(points[0], points[1]);
      for (const dash of dashed(points, lineDash, lineDashOffset)) draw(dash, false);
    }
  }
  return polygons;
}

/** The pixels that lines touch: `left, top, right, bottom`, the last two outside. */
export function boundsOf(lines) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of lines)
    for (let i = 0; i < line.length; i += 2) {
      left = Math.min(left, line[i]);
      right = Math.max(right, line[i]);
      top = Math.min(top, line[i + 1]);
      bottom = Math.max(bottom, line[i + 1]);
    }
  return left > right ? [0, 0, 0, 0] : [Math.floor(left), Math.floor(top), Math.ceil(right), Math.ceil(bottom)];
}

/** Whether lines are one that goes round once and only ever turns the same way, so that no part of it lies over another. */
export function isConvex(lines) {
  const [line, ...others] = lines.filter(({ length }) => length > 5),
    ways = [];
  if (!line || others.length) return false;
  let [x, y] = line.slice(-2);
  for (let i = 0; i < line.length; i += 2) {
    const [dx, dy] = [line[i] - x, line[i + 1] - y];
    if (Math.abs(dx) + Math.abs(dy) > 1e-6) ways.push([dx, dy]);
    [x, y] = [line[i], line[i + 1]];
  }
  const turns = ways.map(([dx, dy], i) => {
    const [px, py] = ways.at(i - 1);
    return Math.atan2(px * dy - py * dx, px * dx + py * dy);
  });
  // Once round is 6.28, and what lies straight may be a little off.
  return (
    Math.abs(turns.reduce((sum, turn) => sum + turn, 0)) < 7 &&
    (turns.every(turn => turn > -0.001) || turns.every(turn => turn < 0.001))
  );
}

// One set of buffers serves every scan. A scan leaves them empty. `marks` tells of each cell whether an edge touches it.
let cells = new Float32Array(0),
  marks = new Uint8Array(0),
  firsts = new Int32Array(0),
  lasts = new Int32Array(0);
/** From this many pixels on, what lies evenly between two edges is told as a part of its row. */
const LONG = 8;

/**
 * Tells how much of each pixel in a box the polygons cover: `row(y, from, to, cover)` for a part of a row, with `cover[0]`
 * for the pixel at `from`, or without `cover` where all of it is covered. Every edge adds the area to its right, and the
 * sum along a row is the cover. What is not covered is left out, unless `all` asks for every row in its full width.
 */
export function scan(lines, evenOdd, [left, top, right, bottom], row, all = false) {
  const width = right - left,
    height = bottom - top,
    stride = width + 2;
  if (width <= 0 || height <= 0) return;
  if (cells.length < stride * height) {
    cells = new Float32Array(stride * height);
    marks = new Uint8Array(stride * height);
  }
  if (firsts.length < height) {
    firsts = new Int32Array(height);
    lasts = new Int32Array(height);
  }
  firsts.fill(stride, 0, height);
  lasts.fill(-1, 0, height);
  // An edge inside the box, from the top down. `way` is 1 or -1 for the way it is drawn.
  function add(x, y, u, v, way) {
    const slope = (u - x) / (v - y),
      end = Math.min(height, Math.ceil(v));
    for (let line = Math.floor(y); line < end; line++) {
      const down = Math.min(line + 1, v) - Math.max(line, y),
        next = x + slope * down,
        d = down * way,
        // A sum of steps may end a little outside.
        near = Math.max(0, Math.min(x, next)),
        far = Math.min(width, Math.max(x, next)),
        first = Math.floor(near),
        last = Math.ceil(far),
        at = line * stride + first;
      if (first < firsts[line]) firsts[line] = first;
      if (last > lasts[line]) lasts[line] = last;
      if (last <= first + 1) {
        const middle = (x + next) / 2 - first;
        cells[at] += d - d * middle;
        cells[at + 1] += d * middle;
        marks[at] = marks[at + 1] = 1;
        if (first + 1 > lasts[line]) lasts[line] = first + 1;
      } else {
        marks.fill(1, at, line * stride + last + 1);
        const share = 1 / (far - near),
          open = 1 - (near - first),
          head = (share * open * open) / 2,
          close = far - last + 1,
          tail = (share * close * close) / 2;
        cells[at] += d * head;
        if (last === first + 2) cells[at + 1] += d * (1 - head - tail);
        else {
          const second = share * (0.5 + open);
          cells[at + 1] += d * (second - head);
          for (let i = first + 2; i < last - 1; i++) cells[line * stride + i] += d * share;
          cells[line * stride + last - 1] += d * (1 - second - (last - first - 3) * share - tail);
        }
        cells[line * stride + last] += d * tail;
      }
      x = next;
    }
  }
  function edge(x, y, u, v) {
    if (y === v) return;
    const way = y < v ? 1 : -1;
    if (way < 0) [x, y, u, v] = [u, v, x, y];
    if (v <= 0 || y >= height) return;
    const slope = (u - x) / (v - y);
    if (y < 0) {
      x -= y * slope;
      y = 0;
    }
    if (v > height) {
      u += (height - v) * slope;
      v = height;
    }
    // What is left of the box covers all of it from there on. What is right of it ends the cover there.
    if (x <= 0 && u <= 0) add(0, y, 0, v, way);
    else if (x >= width && u >= width) add(width, y, width, v, way);
    else if (x >= 0 && u >= 0 && x <= width && u <= width) add(x, y, u, v, way);
    else {
      const cuts = [0, width].map(side => y + (side - x) / slope).filter(at => at > y && at < v);
      let [px, py] = [x, y];
      for (const at of [...cuts.sort((s, t) => s - t), v]) {
        const next = at === v ? u : x + (at - y) * slope,
          middle = (px + next) / 2,
          hold = value => Math.min(width, Math.max(0, value));
        if (middle < 0) add(0, py, 0, at, way);
        else add(hold(px), py, hold(next), at, way);
        [px, py] = [next, at];
      }
    }
  }
  for (const line of lines) {
    const end = line.length;
    if (end < 6) continue;
    let [x, y] = [line[end - 2] - left, line[end - 1] - top];
    for (let i = 0; i < end; i += 2) {
      const u = line[i] - left,
        v = line[i + 1] - top;
      edge(x, y, u, v);
      x = u;
      y = v;
    }
  }
  const cover = new Float32Array(width);
  for (let y = 0; y < height; y++) {
    const start = y * stride,
      end = all ? width : Math.min(width, lasts[y] + 1);
    let from = all ? 0 : firsts[y],
      x = from,
      sum = 0;
    // The cell after the row, which none of its pixels has, ends the last stretch.
    if (x < end) marks[start + stride - 1] = 1;
    while (x < end) {
      const isTouched = marks[start + x] === 1,
        next = isTouched ? x + 1 : Math.min(end, marks.indexOf(1, start + x) - start);
      if (isTouched) sum += cells[start + x];
      const total = sum < 0 ? -sum : sum,
        share = evenOdd ? Math.abs(total - 2 * Math.round(total / 2)) : total > 1 ? 1 : total;
      if (next - x < LONG || all || (share > 0.001 && share < 0.999)) cover.fill(share, x - from, next - from);
      else {
        if (x > from) row(y + top, left + from, left + x, cover);
        if (share >= 0.999) row(y + top, left + x, left + next);
        from = next;
      }
      x = next;
    }
    if (end > from) row(y + top, left + from, left + end, cover);
    if (all || firsts[y] < stride) {
      const touched = start + Math.min(firsts[y], stride - 1);
      cells.fill(0, touched, start + stride);
      marks.fill(0, touched, start + stride);
    }
  }
}

/** Whether a point is inside polygons. */
export function holds(lines, evenOdd, x, y) {
  let count = 0;
  for (const line of lines) {
    const end = line.length;
    let [px, py] = [line[end - 2], line[end - 1]];
    for (let i = 0; i < end; i += 2) {
      const [u, v] = [line[i], line[i + 1]];
      if (py <= y !== v <= y && px + ((y - py) * (u - px)) / (v - py) > x) count += v > py ? 1 : -1;
      [px, py] = [u, v];
    }
  }
  return evenOdd ? count % 2 !== 0 : count !== 0;
}
