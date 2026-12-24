// SPDX-License-Identifier: Apache-2.0
import { columnOf, createCutter, PLACES, rowOf } from './device-cuts.mjs';
import { PLAIN } from './tints.mjs';

/** Draws of one picture are joined up to this many corners, which one mesh still holds with the next draw. */
const JOINED_VERTICES = 16384;
/** Numbers of a corner while it is clipped: x, y, u, v and how much of its alpha it keeps. */
const CORNER = 5;

/**
 * What one frame draws, in order: triangles that each read one picture. They are given where the classic renderer has
 * them and kept where the device puts them, in pixels of the canvas. Clips are in such pixels and are applied here, on
 * the triangles, so that draws on both sides of a clip can still share a mesh. Texture coordinates are texels of the
 * picture; they become page coordinates once the picture has its place on a page. `covers` holds for each corner how
 * much of the alpha of its draw it has. A picture may have a copy that `tints` gave the tint of the draw.
 */
export function createDrawList(tints) {
  let points = new Float32Array(4096 * 4);
  let covers = new Float32Array(4096);
  let indices = new Uint32Array(4096 * 6);
  let vertices = 0,
    indexed = 0,
    used = 0;
  const draws = [];
  // Scratch for one clipped polygon.
  let from = new Float64Array(64 * CORNER),
    to = new Float64Array(64 * CORNER);
  // Where the corners of one mesh are on the device.
  let placed = new Float64Array(256);
  // Half the size the classic renderer reckons with, and half the size of the canvas.
  let halfWide = 1,
    halfHigh = 1,
    shownWide = 1,
    shownHigh = 1;
  // Where the classic shader has a corner put. The one of Egret 7 rounds in another way, and a pixel whose middle is
  // next to a slanting edge would change over.
  const across = x => columnOf(x, halfWide, shownWide) / PLACES,
    down = y => rowOf(y, halfHigh, shownHigh) / PLACES;
  // The corners of one outline that is cut at whole pixels, in places of the device.
  const cutter = createCutter(),
    column = new Float64Array(4),
    row = new Float64Array(4);

  function reserve(vertexCount, indexCount) {
    if ((vertices + vertexCount) * 4 > points.length) {
      const next = new Float32Array(Math.max(points.length * 2, (vertices + vertexCount) * 4));
      next.set(points);
      points = next;
      const more = new Float32Array(next.length / 4);
      more.set(covers);
      covers = more;
    }
    if (indexed + indexCount > indices.length) {
      const next = new Uint32Array(Math.max(indices.length * 2, indexed + indexCount));
      next.set(indices);
      indices = next;
    }
  }

  function begin(plain, paint, smooth) {
    const copy = tints?.copyOf(plain, paint.tint),
      picture = copy ?? plain,
      tint = copy === undefined ? paint.tint : PLAIN,
      last = used > 0 ? draws[used - 1] : undefined;
    if (
      last !== undefined &&
      last.picture === picture &&
      last.vertices < JOINED_VERTICES &&
      last.smooth === smooth &&
      last.blend === paint.blend &&
      last.alpha === paint.alpha &&
      last.tint === tint
    )
      return last;
    const draw = (draws[used] ??= {});
    used++;
    draw.picture = picture;
    draw.smooth = smooth;
    draw.blend = paint.blend;
    draw.alpha = paint.alpha;
    draw.tint = tint;
    draw.vertex = vertices;
    draw.index = indexed;
    draw.vertices = 0;
    draw.indices = 0;
    return draw;
  }

  /** Cuts the polygon in `from` to the side of the line where `nx * x + ny * y >= limit`; returns its corners left. */
  function cut(count, nx, ny, limit) {
    let left = 0;
    if ((count + 2) * CORNER > to.length) {
      const grown = new Float64Array(to.length * 2);
      to = grown;
      const copy = new Float64Array(to.length);
      copy.set(from);
      from = copy;
    }
    for (let i = 0; i < count; i++) {
      const p = i * CORNER,
        q = ((i + 1) % count) * CORNER;
      const dp = nx * from[p] + ny * from[p + 1] - limit,
        dq = nx * from[q] + ny * from[q + 1] - limit;
      if (dp >= 0) {
        for (let k = 0; k < CORNER; k++) to[left * CORNER + k] = from[p + k];
        left++;
      }
      if (dp >= 0 !== dq >= 0) {
        const t = dp / (dp - dq);
        for (let k = 0; k < CORNER; k++) to[left * CORNER + k] = from[p + k] + (from[q + k] - from[p + k]) * t;
        left++;
      }
    }
    const swap = from;
    from = to;
    to = swap;
    return left;
  }

  /**
   * Draws the first `count` corners in `from` as far as a clip of whole pixels shows them: a triangle, or a box with
   * level sides. What the corners read changes evenly between the places where the device has them, so each corner of
   * what is left gets what the device would read there.
   */
  function drawInside(count, clip, picture, paint, smooth) {
    for (let i = 0; i < count; i++) {
      column[i] = from[i * CORNER] * PLACES;
      row[i] = from[i * CORNER + 1] * PLACES;
    }
    const last = count - 1,
      x1 = column[1] - column[0],
      y1 = row[1] - row[0],
      x2 = column[last] - column[0],
      y2 = row[last] - row[0],
      area = x1 * y2 - x2 * y1;
    if (area === 0) return;
    const left = cutter.cut(count, column, row, clip);
    for (let k = 2; k < CORNER; k++) {
      const start = from[k],
        one = from[CORNER + k] - start,
        two = from[last * CORNER + k] - start,
        byColumn = (one * y2 - two * y1) / area,
        byRow = (two * x1 - one * x2) / area;
      for (let i = 0; i < left; i++)
        to[i * CORNER + k] = start + (cutter.x[i] - column[0]) * byColumn + (cutter.y[i] - row[0]) * byRow;
    }
    for (let i = 0; i < left; i++) {
      to[i * CORNER] = cutter.x[i] / PLACES;
      to[i * CORNER + 1] = cutter.y[i] / PLACES;
    }
    const swap = from;
    from = to;
    to = swap;
    fill(left, cutter.order, picture, paint, smooth);
  }

  function clipped(count, clip) {
    count = cut(count, 1, 0, clip.x0);
    if (count > 2) count = cut(count, -1, 0, -clip.x1);
    if (count > 2) count = cut(count, 0, 1, clip.y0);
    if (count > 2) count = cut(count, 0, -1, -clip.y1);
    for (let shape = clip.shape; shape !== undefined && count > 2; shape = shape.next)
      for (let e = 0; e < shape.edges.length && count > 2; e += 3)
        count = cut(count, shape.edges[e], shape.edges[e + 1], shape.edges[e + 2]);
    return count;
  }

  /** Draws the convex outline in `from`. */
  function fan(count, picture, paint, smooth) {
    const order = [];
    for (let i = 2; i < count; i++) order.push(0, i - 1, i);
    fill(count, order, picture, paint, smooth);
  }

  /** Draws the triangles between corners in `from` that `order` lists. */
  function fill(count, order, picture, paint, smooth) {
    if (order.length === 0) return;
    let sum = 0;
    for (let i = 0; i < count * CORNER; i++) sum += from[i];
    if (!Number.isFinite(sum)) return;
    const draw = begin(picture, paint, smooth);
    reserve(count, order.length);
    const base = vertices - draw.vertex;
    for (let i = 0; i < count; i++) {
      const at = (vertices + i) * 4;
      points[at] = Math.round(from[i * CORNER] * PLACES) / PLACES;
      points[at + 1] = Math.round(from[i * CORNER + 1] * PLACES) / PLACES;
      points[at + 2] = from[i * CORNER + 2];
      points[at + 3] = from[i * CORNER + 3];
      // Where a clip cuts, rounding can carry it past its ends.
      covers[vertices + i] = Math.min(Math.max(from[i * CORNER + 4], 0), 1);
    }
    for (const corner of order) indices[indexed++] = base + corner;
    vertices += count;
    draw.vertices += count;
    draw.indices += order.length;
  }

  return {
    get draws() {
      return draws;
    },
    get length() {
      return used;
    },
    get points() {
      return points;
    },
    get covers() {
      return covers;
    },
    get indices() {
      return indices;
    },
    /** Canvas pixels under the triangles of a draw. */
    areaOf(index) {
      const { vertex, index: first, indices: count } = draws[index];
      let area = 0;
      for (let i = first; i < first + count; i += 3) {
        const p = (vertex + indices[i]) * 4,
          q = (vertex + indices[i + 1]) * 4,
          r = (vertex + indices[i + 2]) * 4;
        area += Math.abs(
          (points[q] - points[p]) * (points[r + 1] - points[p + 1]) -
            (points[r] - points[p]) * (points[q + 1] - points[p + 1])
        );
      }
      return area / 2;
    },
    get vertexCount() {
      return vertices;
    },
    /** Starts a frame on a canvas of this size, for which the classic renderer reckons with `wide` and `high`. */
    reset(width, height, wide = width, high = height) {
      for (let i = 0; i < used; i++) draws[i].picture = undefined;
      vertices = indexed = used = 0;
      shownWide = width / 2;
      shownHigh = height / 2;
      halfWide = wide / 2;
      halfHigh = high / 2;
    },
    /**
     * A four-cornered picture, its corners in order around it. What is not at a finite place is not drawn: a project may
     * give an object a place or a size that is no number.
     */
    quad(picture, paint, smooth, clip, ax, ay, bx, by, cx, cy, dx, dy, u0, v0, u1, v1, u2, v2, u3, v3) {
      const x0 = across(ax),
        y0 = down(ay),
        x1 = across(bx),
        y1 = down(by),
        x2 = across(cx),
        y2 = down(cy),
        x3 = across(dx),
        y3 = down(dy);
      const left = Math.min(x0, x1, x2, x3),
        right = Math.max(x0, x1, x2, x3),
        top = Math.min(y0, y1, y2, y3),
        bottom = Math.max(y0, y1, y2, y3);
      if (!(right > clip.x0 && left < clip.x1 && bottom > clip.y0 && top < clip.y1)) return;
      if (!Number.isFinite(right - left + bottom - top + u0 + v0 + u1 + v1 + u2 + v2 + u3 + v3)) return;
      if (clip.shape === undefined && left >= clip.x0 && right <= clip.x1 && top >= clip.y0 && bottom <= clip.y1) {
        const draw = begin(picture, paint, smooth);
        reserve(4, 6);
        const base = vertices - draw.vertex;
        let p = vertices * 4;
        points[p++] = x0;
        points[p++] = y0;
        points[p++] = u0;
        points[p++] = v0;
        points[p++] = x1;
        points[p++] = y1;
        points[p++] = u1;
        points[p++] = v1;
        points[p++] = x2;
        points[p++] = y2;
        points[p++] = u2;
        points[p++] = v2;
        points[p++] = x3;
        points[p++] = y3;
        points[p++] = u3;
        points[p++] = v3;
        for (let i = 0; i < 4; i++) covers[vertices + i] = 1;
        indices[indexed++] = base;
        indices[indexed++] = base + 1;
        indices[indexed++] = base + 2;
        indices[indexed++] = base;
        indices[indexed++] = base + 2;
        indices[indexed++] = base + 3;
        vertices += 4;
        draw.vertices += 4;
        draw.indices += 6;
        return;
      }
      const level = (x0 === x3 && y0 === y1) || (x0 === x1 && y0 === y3),
        all = [x0, y0, u0, v0, 1, x1, y1, u1, v1, 1, x2, y2, u2, v2, 1, x3, y3, u3, v3, 1];
      from.set(all);
      if (clip.shape !== undefined) fan(clipped(4, clip), picture, paint, smooth);
      else if (level) drawInside(4, clip, picture, paint, smooth);
      else {
        // The device has two triangles, each with its own way from corner to corner.
        drawInside(3, clip, picture, paint, smooth);
        from.set(all.slice(0, CORNER));
        from.set(all.slice(2 * CORNER), CORNER);
        drawInside(3, clip, picture, paint, smooth);
      }
    },
    /**
     * Triangles that share corners: `corners` holds x, y, u and v of each, and `cover` its part of the alpha. A triangle
     * without three corners is not drawn.
     */
    mesh(picture, paint, smooth, clip, corners, count, order, cover) {
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity,
        sum = 0;
      if (count * 2 > placed.length) placed = new Float64Array(count * 4);
      for (let i = 0; i < count; i++) {
        const x = (placed[i * 2] = across(corners[i * 4])),
          y = (placed[i * 2 + 1] = down(corners[i * 4 + 1]));
        sum += x + y + corners[i * 4 + 2] + corners[i * 4 + 3];
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
      if (!(right > clip.x0 && left < clip.x1 && bottom > clip.y0 && top < clip.y1)) return;
      const isCorner = index => index >= 0 && index < count,
        isWhole = Number.isFinite(sum) && order.length % 3 === 0 && order.every(isCorner);
      if (
        isWhole &&
        clip.shape === undefined &&
        left >= clip.x0 &&
        right <= clip.x1 &&
        top >= clip.y0 &&
        bottom <= clip.y1
      ) {
        const draw = begin(picture, paint, smooth);
        reserve(count, order.length);
        const base = vertices - draw.vertex;
        for (let i = 0; i < count; i++) {
          const at = (vertices + i) * 4;
          points[at] = placed[i * 2];
          points[at + 1] = placed[i * 2 + 1];
          points[at + 2] = corners[i * 4 + 2];
          points[at + 3] = corners[i * 4 + 3];
          covers[vertices + i] = cover === undefined ? 1 : cover[i];
        }
        for (let i = 0; i < order.length; i++) indices[indexed++] = base + order[i];
        vertices += count;
        draw.vertices += count;
        draw.indices += order.length;
        return;
      }
      for (let i = 0; i + 2 < order.length; i += 3) {
        if (!isWhole && !(isCorner(order[i]) && isCorner(order[i + 1]) && isCorner(order[i + 2]))) continue;
        for (let k = 0; k < 3; k++) {
          const at = order[i + k],
            p = k * CORNER;
          from[p] = placed[at * 2];
          from[p + 1] = placed[at * 2 + 1];
          from[p + 2] = corners[at * 4 + 2];
          from[p + 3] = corners[at * 4 + 3];
          from[p + 4] = cover === undefined ? 1 : cover[at];
        }
        if (clip.shape !== undefined) fan(clipped(3, clip), picture, paint, smooth);
        else drawInside(3, clip, picture, paint, smooth);
      }
    }
  };
}

/** A clip rectangle in canvas pixels, kept inside another one. */
export function clipTo(outer, x0, y0, x1, y1) {
  return {
    x0: Math.max(outer.x0, x0),
    y0: Math.max(outer.y0, y0),
    x1: Math.min(outer.x1, x1),
    y1: Math.min(outer.y1, y1),
    shape: outer.shape
  };
}

/**
 * A clip rectangle as a canvas has it, kept inside another one: a pixel it covers in part is drawn in part. Its `bands`
 * are clips that together make it, each with how much of its pixels it covers.
 */
export function clipSoftly(outer, x0, y0, x1, y1) {
  const snap = value => (Math.abs(value - Math.round(value)) < 1 / 512 ? Math.round(value) : value),
    edge = outer.edge ?? outer;
  const inner = {
    x0: snap(Math.max(edge.x0, x0)),
    y0: snap(Math.max(edge.y0, y0)),
    x1: snap(Math.min(edge.x1, x1)),
    y1: snap(Math.min(edge.y1, y1))
  };
  const { shape } = outer,
    clip = {
      x0: Math.floor(inner.x0),
      y0: Math.floor(inner.y0),
      x1: Math.ceil(inner.x1),
      y1: Math.ceil(inner.y1),
      shape,
      edge: inner
    };
  if ([inner.x0, inner.y0, inner.x1, inner.y1].every(Number.isInteger)) return clip;
  const split = (from, to) => {
    if (!(to > from)) return [];
    const first = Math.floor(from),
      last = Math.ceil(to);
    if (last - first === 1) return [{ from: first, to: last, cover: to - from }];
    const parts = [],
      start = Math.ceil(from),
      end = Math.floor(to);
    if (start > first) parts.push({ from: first, to: start, cover: start - from });
    if (end > start) parts.push({ from: start, to: end, cover: 1 });
    if (last > end) parts.push({ from: end, to: last, cover: to - end });
    return parts;
  };
  clip.bands = [];
  for (const down of split(inner.y0, inner.y1))
    for (const across of split(inner.x0, inner.x1))
      clip.bands.push({
        x0: across.from,
        y0: down.from,
        x1: across.to,
        y1: down.to,
        shape,
        cover: across.cover * down.cover
      });
  return clip;
}

/** A clip of any convex outline, given by its corners in order, kept inside another clip. */
export function clipToShape(outer, corners) {
  const count = corners.length / 2,
    edges = [];
  let area = 0,
    x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = corners[i * 2],
      y = corners[i * 2 + 1],
      next = ((i + 1) % count) * 2;
    area += x * corners[next + 1] - corners[next] * y;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const side = area >= 0 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const x = corners[i * 2],
      y = corners[i * 2 + 1],
      next = ((i + 1) % count) * 2;
    const nx = -(corners[next + 1] - y) * side,
      ny = (corners[next] - x) * side;
    edges.push(nx, ny, nx * x + ny * y);
  }
  const clip = clipTo(outer, x0, y0, x1, y1);
  clip.shape = { edges, next: outer.shape };
  return clip;
}
