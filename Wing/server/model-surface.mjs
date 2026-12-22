// SPDX-License-Identifier: Apache-2.0
// How far apart the surfaces of two parts of a 3D model are, for the check of the models a game builds in code
// (`model-check.mjs`).
//
// The check measures most parts by their convex hulls, which is quick and is the part itself for a box, a ball or a
// post. A bowl, a shell, a hood or a loft that bends is not its hull: a fruit held above the bottom of a bowl lies
// within the bowl's hull and touches nothing. For such a part the check measures here, from triangle to triangle, over
// a tree of boxes for each part so that only the triangles near each other are compared.
//
// Written for Wing from the textbook definitions: the nearest points of two segments and of a point and a triangle by
// their normal equations, and what lies within a solid by the turns of its surface about a point.

/** Triangles in a leaf of a part's tree. */
const LEAF = 6;
/**
 * The ways a point is looked out from to say whether it lies in the solid of a part. None runs along an axis, where
 * the edges of modelled shapes line up.
 */
const WAYS = [
  [0.8123, 0.4279, 0.3961],
  [-0.7411, 0.3319, -0.5837],
  [0.2917, 0.9173, -0.2713],
  [-0.3527, -0.8819, 0.3127],
  [0.4517, -0.3373, -0.8261],
  [-0.2411, 0.1973, 0.9503]
];

/**
 * The tree of a part's triangles, from their corners as x, y, z in a row: `null` for a part with none. A node is the
 * box of what it holds; a leaf names a run of `order`, any other its second child, the first standing right after it.
 */
export function surfaceOf(positions) {
  const total = Math.floor((positions?.length || 0) / 9);
  const triangles = new Float64Array(total * 9);
  let count = 0;
  for (let t = 0; t < total; t++) {
    let sound = true;
    for (let k = 0; k < 9; k++) {
      const value = positions[t * 9 + k];
      if (!Number.isFinite(value)) sound = false;
      triangles[count * 9 + k] = value;
    }
    if (sound) count++;
  }
  if (!count) return null;
  const order = new Uint32Array(count);
  const middle = new Float64Array(count * 3);
  for (let t = 0; t < count; t++) {
    order[t] = t;
    for (let k = 0; k < 3; k++)
      middle[t * 3 + k] = (triangles[t * 9 + k] + triangles[t * 9 + 3 + k] + triangles[t * 9 + 6 + k]) / 3;
  }
  const boxes = [];
  // For each node: where its run starts and ends, and its second child, 0 for a leaf.
  const nodes = [];
  const waiting = [[0, count, -1]];
  while (waiting.length) {
    const [from, to, parent] = waiting.pop();
    const node = nodes.length / 3;
    if (parent >= 0) nodes[parent * 3 + 2] = node;
    nodes.push(from, to, 0);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const spread = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      const t = order[i];
      for (let k = 0; k < 3; k++) {
        for (let c = 0; c < 3; c++) {
          const value = triangles[t * 9 + c * 3 + k];
          if (value < box[k]) box[k] = value;
          if (value > box[k + 3]) box[k + 3] = value;
        }
        const value = middle[t * 3 + k];
        if (value < spread[k]) spread[k] = value;
        if (value > spread[k + 3]) spread[k + 3] = value;
      }
    }
    boxes.push(...box);
    if (to - from <= LEAF) continue;
    const wide = [0, 1, 2].map(k => spread[k + 3] - spread[k]);
    const axis = wide[0] >= wide[1] && wide[0] >= wide[2] ? 0 : wide[1] >= wide[2] ? 1 : 2;
    // Many triangles about one point have no middle to part them at.
    if (!(wide[axis] > 0)) continue;
    const cut = (spread[axis] + spread[axis + 3]) / 2;
    let low = from;
    let high = to - 1;
    while (low <= high) {
      if (middle[order[low] * 3 + axis] < cut) low++;
      else {
        const t = order[low];
        order[low] = order[high];
        order[high--] = t;
      }
    }
    if (low === from || low === to) continue;
    // The second child is taken up after the whole of the first, which stands right after this node.
    waiting.push([low, to, node], [from, low, -1]);
  }
  return { triangles, count, order, nodes: Uint32Array.from(nodes), boxes: Float64Array.from(boxes) };
}

/** The square of the distance between two boxes of two trees. */
function boxesApart(a, i, b, j) {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const gap = Math.max(0, a[i * 6 + k] - b[j * 6 + k + 3], b[j * 6 + k] - a[i * 6 + k + 3]);
    sum += gap * gap;
  }
  return sum;
}

/**
 * Whether a triangle of the edges u and v, with n their cross product, is no more than a line: at the pole of a turned
 * shape one side has no length but what rounding left it. It has no face to stand over or go through that arithmetic
 * could find; its edges say where it is.
 */
function isLine(nn, ux, uy, uz, vx, vy, vz) {
  const long = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz);
  return !(nn > 1e-20 * long * long);
}

const clamp = value => (value < 0 ? 0 : value > 1 ? 1 : value);

/** The square of the distance between the segments from `p` to `p2` and from `q` to `q2`, corners of `a` and `b`. */
function segmentsApart(a, p, p2, b, q, q2) {
  const ux = a[p2] - a[p];
  const uy = a[p2 + 1] - a[p + 1];
  const uz = a[p2 + 2] - a[p + 2];
  const vx = b[q2] - b[q];
  const vy = b[q2 + 1] - b[q + 1];
  const vz = b[q2 + 2] - b[q + 2];
  const wx = a[p] - b[q];
  const wy = a[p + 1] - b[q + 1];
  const wz = a[p + 2] - b[q + 2];
  const uu = ux * ux + uy * uy + uz * uz;
  const uv = ux * vx + uy * vy + uz * vz;
  const vv = vx * vx + vy * vy + vz * vz;
  const uw = ux * wx + uy * wy + uz * wz;
  const vw = vx * wx + vy * wy + vz * wz;
  const det = uu * vv - uv * uv;
  // Along the first segment, then the nearest there of the second, then back: each answer kept on its segment.
  let s = det > 1e-12 * uu * vv ? clamp((uv * vw - vv * uw) / det) : 0;
  const t = vv > 0 ? clamp((s * uv + vw) / vv) : 0;
  s = uu > 0 ? clamp((t * uv - uw) / uu) : 0;
  const x = wx + s * ux - t * vx;
  const y = wy + s * uy - t * vy;
  const z = wz + s * uz - t * vz;
  return x * x + y * y + z * z;
}

/**
 * The square of the distance from the corner `p` of `a` to the triangle at `t` of `b` where the corner stands over its
 * inside; `Infinity` where it does not, as an edge of the triangle is nearer there.
 */
function cornerOver(a, p, b, t) {
  const ux = b[t + 3] - b[t];
  const uy = b[t + 4] - b[t + 1];
  const uz = b[t + 5] - b[t + 2];
  const vx = b[t + 6] - b[t];
  const vy = b[t + 7] - b[t + 1];
  const vz = b[t + 8] - b[t + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const nn = nx * nx + ny * ny + nz * nz;
  if (isLine(nn, ux, uy, uz, vx, vy, vz)) return Infinity;
  const wx = a[p] - b[t];
  const wy = a[p + 1] - b[t + 1];
  const wz = a[p + 2] - b[t + 2];
  const s = (nx * (wy * vz - wz * vy) + ny * (wz * vx - wx * vz) + nz * (wx * vy - wy * vx)) / nn;
  const r = (nx * (uy * wz - uz * wy) + ny * (uz * wx - ux * wz) + nz * (ux * wy - uy * wx)) / nn;
  if (s < 0 || r < 0 || s + r > 1) return Infinity;
  const height = nx * wx + ny * wy + nz * wz;
  return (height * height) / nn;
}

/** Whether the segment from `p` to `p2`, corners of `a`, goes through the triangle at `t` of `b`. */
function goesThrough(a, p, p2, b, t) {
  const turn = crossing(b, t, a[p], a[p + 1], a[p + 2], a[p2] - a[p], a[p2 + 1] - a[p + 1], a[p2 + 2] - a[p + 2], 1);
  return turn !== 0;
}

/**
 * Whether the line from (x, y, z) along (dx, dy, dz), no farther than `reach` of it, crosses the triangle at `t`:
 * 1 where it comes out of the triangle's face, -1 where it goes in, 0 where it does not cross.
 */
function crossing(b, t, x, y, z, dx, dy, dz, reach) {
  const ux = b[t + 3] - b[t];
  const uy = b[t + 4] - b[t + 1];
  const uz = b[t + 5] - b[t + 2];
  const vx = b[t + 6] - b[t];
  const vy = b[t + 7] - b[t + 1];
  const vz = b[t + 8] - b[t + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const along = dx * nx + dy * ny + dz * nz;
  if (along === 0 || isLine(nx * nx + ny * ny + nz * nz, ux, uy, uz, vx, vy, vz)) return 0;
  const wx = x - b[t];
  const wy = y - b[t + 1];
  const wz = z - b[t + 2];
  const at = -(wx * nx + wy * ny + wz * nz) / along;
  if (!(at >= 0 && at <= reach)) return 0;
  const qx = wy * dz - wz * dy;
  const qy = wz * dx - wx * dz;
  const qz = wx * dy - wy * dx;
  const s = -(vx * qx + vy * qy + vz * qz) / along;
  if (s < 0 || s > 1) return 0;
  const r = (ux * qx + uy * qy + uz * qz) / along;
  if (r < 0 || s + r > 1) return 0;
  return along > 0 ? 1 : -1;
}

/** The square of the distance between two triangles, 0 where they cross. */
function trianglesApart(a, s, b, t) {
  let best = Infinity;
  for (let i = 0; i < 9; i += 3) best = Math.min(best, cornerOver(a, s + i, b, t), cornerOver(b, t + i, a, s));
  for (let i = 0; i < 9; i += 3)
    for (let j = 0; j < 9; j += 3)
      best = Math.min(best, segmentsApart(a, s + i, s + ((i + 3) % 9), b, t + j, t + ((j + 3) % 9)));
  if (best === 0) return 0;
  for (let i = 0; i < 9; i += 3)
    if (goesThrough(a, s + i, s + ((i + 3) % 9), b, t) || goesThrough(b, t + i, t + ((i + 3) % 9), a, s)) return 0;
  return best;
}

/**
 * The distance between two surfaces, and the triangles that are that near. It stops at the first two found within
 * `near`, which is all that parts that touch are asked. Null when it takes more comparisons than `work` holds, which
 * it counts down.
 */
export function surfacesApart(a, b, near = 0, work = { left: Infinity }) {
  let best = Infinity;
  let at = [0, 0];
  const enough = near * near;
  const waiting = [0, 0, boxesApart(a.boxes, 0, b.boxes, 0)];
  while (waiting.length) {
    const lower = waiting.pop();
    const j = waiting.pop();
    const i = waiting.pop();
    if (lower >= best) continue;
    const second = a.nodes[i * 3 + 2];
    const other = b.nodes[j * 3 + 2];
    if (!second && !other) {
      for (let m = a.nodes[i * 3]; m < a.nodes[i * 3 + 1]; m++)
        for (let n = b.nodes[j * 3]; n < b.nodes[j * 3 + 1]; n++) {
          if (--work.left < 0) return null;
          const found = trianglesApart(a.triangles, a.order[m] * 9, b.triangles, b.order[n] * 9);
          if (found < best) {
            best = found;
            at = [a.order[m], b.order[n]];
            if (best <= enough) return { distance: Math.sqrt(best), at };
          }
        }
      continue;
    }
    // The larger of the two is opened, and its nearer child looked at first.
    const splitFirst = second && (!other || widthOf(a.boxes, i) >= widthOf(b.boxes, j));
    const pairs = splitFirst
      ? [
          [i + 1, j],
          [second, j]
        ]
      : [
          [i, j + 1],
          [i, other]
        ];
    const [first, last] = pairs.map(([m, n]) => boxesApart(a.boxes, m, b.boxes, n));
    const nearer = first <= last ? 0 : 1;
    for (const which of [1 - nearer, nearer]) {
      const gap = which ? last : first;
      if (gap < best) waiting.push(pairs[which][0], pairs[which][1], gap);
    }
  }
  return { distance: Math.sqrt(best), at };
}

function widthOf(boxes, i) {
  return Math.max(
    boxes[i * 6 + 3] - boxes[i * 6],
    boxes[i * 6 + 4] - boxes[i * 6 + 1],
    boxes[i * 6 + 5] - boxes[i * 6 + 2]
  );
}

/** How often a surface turns about a point, seen one way: 0 in the open, and in the hollow of a shell. */
function turnsAbout(surface, x, y, z, [dx, dy, dz]) {
  const { boxes, nodes, order, triangles } = surface;
  let turns = 0;
  const waiting = [0];
  while (waiting.length) {
    const node = waiting.pop();
    const o = node * 6;
    let from = 0;
    let to = Infinity;
    for (let k = 0; k < 3; k++) {
      const start = k === 0 ? x : k === 1 ? y : z;
      const way = k === 0 ? dx : k === 1 ? dy : dz;
      const one = (boxes[o + k] - start) / way;
      const two = (boxes[o + k + 3] - start) / way;
      from = Math.max(from, Math.min(one, two));
      to = Math.min(to, Math.max(one, two));
    }
    if (from > to) continue;
    const second = nodes[node * 3 + 2];
    if (second) waiting.push(node + 1, second);
    else
      for (let i = nodes[node * 3]; i < nodes[node * 3 + 1]; i++)
        turns += crossing(triangles, order[i] * 9, x, y, z, dx, dy, dz, Infinity);
  }
  return turns;
}

/**
 * Whether a point lies in the solid of a part, as an eye set into a head: the surface closes about it, whichever way it
 * is looked out from. In the hollow of a bowl of two walls each way crosses both and they cancel out; in a bowl of one
 * wall some way leads out.
 */
export function inSolid(surface, [x, y, z]) {
  return WAYS.every(way => turnsAbout(surface, x, y, z, way) !== 0);
}

/** Corners of up to `most` triangles of a part, spread evenly over them, with those of the triangle `first`. */
function someCorners(surface, first, most = 8) {
  const { triangles, count } = surface;
  const step = Math.max(1, Math.floor(count / most));
  const corners = [[...triangles.subarray(first * 9, first * 9 + 3)]];
  for (let t = 0; t < count && corners.length <= most; t += step)
    corners.push([...triangles.subarray(t * 9, t * 9 + 3)]);
  return corners;
}

/**
 * How far apart two parts are by their surfaces: 0 where one is set into the solid of the other, and null when the
 * surfaces hold too many triangles to compare within `work`.
 */
export function partsApart(a, b, near, work) {
  const found = surfacesApart(a, b, near, work);
  if (!found || found.distance <= near) return found && found.distance;
  if (someCorners(a, found.at[0]).some(corner => inSolid(b, corner))) return 0;
  if (someCorners(b, found.at[1]).some(corner => inSolid(a, corner))) return 0;
  return found.distance;
}

/**
 * Whether a part fills its convex hull to within `slack`, so that a distance to the hull is one to the part: no corner
 * stands over the plane of a triangle by more, and the surface has no opening. `welded` holds its distinct corners
 * (`points`) and which of them each corner of its triangles is (`at`). A part of too many triangles to look through is
 * taken as hollow: its surface then tells how far it is, which is as true of a ball.
 */
export function fillsHull({ points, at }, slack) {
  const count = Math.floor(at.length / 3);
  if (count * points.length > 4e6) return false;
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [points[at[t * 3]], points[at[t * 3 + 1]], points[at[t * 3 + 2]]];
    if (!a || !b || !c) return false;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n);
    if (!(length > 0)) continue;
    const reach = (n[0] * a[0] + n[1] * a[1] + n[2] * a[2]) / length + slack;
    for (const point of points)
      if ((n[0] * point[0] + n[1] * point[1] + n[2] * point[2]) / length > reach) return false;
  }
  // Every edge of a closed surface is shared by two triangles, or by an even number where parts of it meet.
  const edges = new Map();
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 3; k++) {
      const one = at[t * 3 + k];
      const two = at[t * 3 + ((k + 1) % 3)];
      if (one === two) continue;
      const key = one < two ? one * points.length + two : two * points.length + one;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  for (const times of edges.values()) if (times % 2) return false;
  return true;
}
