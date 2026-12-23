// SPDX-License-Identifier: Apache-2.0
/** Draws of one picture are joined up to this many corners, which one mesh still holds with the next draw. */
const JOINED_VERTICES = 16384;

/**
 * What one frame draws, in order: triangles in canvas pixels that each read one picture. Clips are applied here, on
 * the triangles, so that draws on both sides of a clip can still share a mesh. Texture coordinates are texels of the
 * picture; they become page coordinates once the picture has its place on a page.
 */
export function createDrawList() {
  let points = new Float32Array(4096 * 4);
  let indices = new Uint32Array(4096 * 6);
  let vertices = 0,
    indexed = 0,
    used = 0;
  const draws = [];
  // Scratch for one clipped polygon: x, y, u, v for each corner.
  let from = new Float64Array(256),
    to = new Float64Array(256);

  function reserve(vertexCount, indexCount) {
    if ((vertices + vertexCount) * 4 > points.length) {
      const next = new Float32Array(Math.max(points.length * 2, (vertices + vertexCount) * 4));
      next.set(points);
      points = next;
    }
    if (indexed + indexCount > indices.length) {
      const next = new Uint32Array(Math.max(indices.length * 2, indexed + indexCount));
      next.set(indices);
      indices = next;
    }
  }

  function begin(picture, paint, smooth) {
    const last = used > 0 ? draws[used - 1] : undefined;
    if (
      last !== undefined &&
      last.picture === picture &&
      last.vertices < JOINED_VERTICES &&
      last.smooth === smooth &&
      last.blend === paint.blend &&
      last.alpha === paint.alpha &&
      last.tint === paint.tint
    )
      return last;
    const draw = (draws[used] ??= {});
    used++;
    draw.picture = picture;
    draw.smooth = smooth;
    draw.blend = paint.blend;
    draw.alpha = paint.alpha;
    draw.tint = paint.tint;
    draw.vertex = vertices;
    draw.index = indexed;
    draw.vertices = 0;
    draw.indices = 0;
    return draw;
  }

  /** Cuts the polygon in `from` to the side of the line where `nx * x + ny * y >= limit`; returns its corners left. */
  function cut(count, nx, ny, limit) {
    let left = 0;
    if ((count + 2) * 4 > to.length) {
      const grown = new Float64Array(to.length * 2);
      to = grown;
      const copy = new Float64Array(to.length);
      copy.set(from);
      from = copy;
    }
    for (let i = 0; i < count; i++) {
      const p = i * 4,
        q = ((i + 1) % count) * 4;
      const dp = nx * from[p] + ny * from[p + 1] - limit,
        dq = nx * from[q] + ny * from[q + 1] - limit;
      if (dp >= 0) {
        to[left * 4] = from[p];
        to[left * 4 + 1] = from[p + 1];
        to[left * 4 + 2] = from[p + 2];
        to[left * 4 + 3] = from[p + 3];
        left++;
      }
      if (dp >= 0 !== dq >= 0) {
        const t = dp / (dp - dq);
        for (let k = 0; k < 4; k++) to[left * 4 + k] = from[p + k] + (from[q + k] - from[p + k]) * t;
        left++;
      }
    }
    const swap = from;
    from = to;
    to = swap;
    return left;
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

  function fan(count, picture, paint, smooth) {
    if (count < 3) return;
    const draw = begin(picture, paint, smooth);
    reserve(count, (count - 2) * 3);
    const base = vertices - draw.vertex;
    for (let i = 0; i < count * 4; i++) points[vertices * 4 + i] = from[i];
    for (let i = 2; i < count; i++) {
      indices[indexed++] = base;
      indices[indexed++] = base + i - 1;
      indices[indexed++] = base + i;
    }
    vertices += count;
    draw.vertices += count;
    draw.indices += (count - 2) * 3;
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
    reset() {
      for (let i = 0; i < used; i++) draws[i].picture = undefined;
      vertices = indexed = used = 0;
    },
    /** A four-cornered picture, its corners in order around it. */
    quad(picture, paint, smooth, clip, x0, y0, x1, y1, x2, y2, x3, y3, u0, v0, u1, v1, u2, v2, u3, v3) {
      const left = Math.min(x0, x1, x2, x3),
        right = Math.max(x0, x1, x2, x3),
        top = Math.min(y0, y1, y2, y3),
        bottom = Math.max(y0, y1, y2, y3);
      if (!(right > clip.x0 && left < clip.x1 && bottom > clip.y0 && top < clip.y1)) return;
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
      from.set([x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2, x3, y3, u3, v3]);
      fan(clipped(4, clip), picture, paint, smooth);
    },
    /** Triangles that share corners: `corners` holds x, y, u and v of each. */
    mesh(picture, paint, smooth, clip, corners, count, order) {
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity;
      for (let i = 0; i < count; i++) {
        const x = corners[i * 4],
          y = corners[i * 4 + 1];
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
      if (!(right > clip.x0 && left < clip.x1 && bottom > clip.y0 && top < clip.y1)) return;
      if (clip.shape === undefined && left >= clip.x0 && right <= clip.x1 && top >= clip.y0 && bottom <= clip.y1) {
        const draw = begin(picture, paint, smooth);
        reserve(count, order.length);
        const base = vertices - draw.vertex;
        for (let i = 0; i < count * 4; i++) points[vertices * 4 + i] = corners[i];
        for (let i = 0; i < order.length; i++) indices[indexed++] = base + order[i];
        vertices += count;
        draw.vertices += count;
        draw.indices += order.length;
        return;
      }
      for (let i = 0; i + 2 < order.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const at = order[i + k] * 4;
          for (let n = 0; n < 4; n++) from[k * 4 + n] = corners[at + n];
        }
        fan(clipped(3, clip), picture, paint, smooth);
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
