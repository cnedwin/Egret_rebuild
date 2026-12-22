// SPDX-License-Identifier: Apache-2.0
/**
 * What the preview bench measures of a model's triangles (`model-look-page.mjs`): its box, the separate pieces of a
 * mesh, the places where it is thin, and shells turned inside out. Each takes a flat list of triangle corners, nine
 * numbers a triangle, in the space the model stands in. The page loads this file as it is, so it needs neither Node nor
 * the engine, and the tests load it in Node.
 */

/** How thin a place must be to be told, as a share of the model's size. */
export const THIN_SHARE = 0.01;

/** The most triangles whose pieces and thin places are looked for; a larger model is drawn and counted only. */
export const MEASURE_TRIANGLES = 400_000;

/** The box round corner points: `min` and `max`; null for none. Points that are not numbers are left out. */
export function boxOf(positions, box = null) {
  let [x0, y0, z0] = box?.min ?? [Infinity, Infinity, Infinity];
  let [x1, y1, z1] = box?.max ?? [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (!Number.isFinite(x + y + z)) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return x0 > x1 ? null : { min: [x0, y0, z0], max: [x1, y1, z1] };
}

export const sizeOf = box => (box ? box.max.map((v, k) => v - box.min[k]) : [0, 0, 0]);
export const middleOf = box => (box ? box.max.map((v, k) => (v + box.min[k]) / 2) : [0, 0, 0]);

/** Numbers every corner by its place, so that corners in one place, however many vertices they came from, are one. */
function weld(positions, box) {
  // A step of a hundred-thousandth of the box's longest side: 17 bits a coordinate, three in one exact number.
  const step = Math.max(1e-12, ...sizeOf(box)) / 1e5;
  const [x0, y0, z0] = box.min;
  const known = new Map();
  const ids = new Int32Array(positions.length / 3);
  for (let i = 0; i < ids.length; i++) {
    const key =
      Math.round((positions[i * 3] - x0) / step) +
      Math.round((positions[i * 3 + 1] - y0) / step) * 131072 +
      Math.round((positions[i * 3 + 2] - z0) / step) * 17179869184;
    let id = known.get(key);
    if (id === undefined) known.set(key, (id = known.size));
    ids[i] = id;
  }
  return { ids, count: known.size };
}

/**
 * The separate pieces of a mesh: groups of triangles that share no corner with the rest of it, largest first, each
 * with its triangles' numbers (`faces`), its box and whether it is a closed shell turned inside out (`inverted`): every
 * edge has a triangle on both sides, and the volume its triangles enclose is negative.
 */
export function piecesOf(positions) {
  const box = boxOf(positions);
  if (!box) return [];
  const { ids, count } = weld(positions, box);
  const up = Int32Array.from({ length: count }, (_, i) => i);
  const find = a => {
    while (up[a] !== a) a = up[a] = up[up[a]];
    return a;
  };
  for (let f = 0; f < ids.length; f += 3) {
    const a = find(ids[f]);
    up[find(ids[f + 1])] = a;
    up[find(ids[f + 2])] = a;
  }
  const pieces = new Map();
  for (let f = 0; f < ids.length; f += 3) {
    const root = find(ids[f]);
    const piece = pieces.get(root);
    if (piece) piece.push(f / 3);
    else pieces.set(root, [f / 3]);
  }
  return [...pieces.values()]
    .map(faces => {
      const own = new Float64Array(faces.length * 9);
      const edges = new Map();
      let volume = 0;
      faces.forEach((face, i) => {
        for (let k = 0; k < 9; k++) own[i * 9 + k] = positions[face * 9 + k];
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = own.subarray(i * 9, i * 9 + 9);
        volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
        const corners = [ids[face * 3], ids[face * 3 + 1], ids[face * 3 + 2]];
        for (let k = 0; k < 3; k++) {
          const [from, to] = [corners[k], corners[(k + 1) % 3]];
          if (from === to) continue;
          // An edge walked once each way cancels out; one left over has a triangle on one side only.
          const key = from < to ? from * count + to : to * count + from;
          edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
        }
      });
      const closed = [...edges.values()].every(sum => sum === 0);
      const pieceBox = boxOf(own);
      const extent = Math.max(...sizeOf(pieceBox));
      return { faces, box: pieceBox, inverted: closed && volume < -1e-6 * extent ** 3 };
    })
    .sort((a, b) => b.faces.length - a.faces.length);
}

/**
 * The pieces that hang in the air: those whose boxes, grown by `gap`, meet no way to the body of the model, the group
 * of the most triangles. `parts` are `{ corners, box, pieces }`; one without `pieces` counts as a whole. A part that is
 * one piece is left to Wing's model check, which measures the gap itself. Returns a set of pieces.
 */
export function looseIn(parts, gap) {
  const items = parts.flatMap(({ corners, box, pieces }) =>
    pieces
      ? pieces.map(piece => ({
          box: piece.box,
          triangles: piece.faces.length,
          piece: pieces.length > 1 ? piece : null
        }))
      : [{ box, triangles: corners.length / 9, piece: null }]
  );
  items.sort((a, b) => a.box.min[0] - b.box.min[0]);
  const up = items.map((_, i) => i);
  const find = i => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  items.forEach((a, i) => {
    // Sorted along x: what begins past this one's end meets it no more, nor does anything after it.
    for (let j = i + 1; j < items.length && items[j].box.min[0] - gap <= a.box.max[0]; j++) {
      const b = items[j];
      if ([1, 2].every(k => a.box.min[k] - gap <= b.box.max[k] && b.box.min[k] - gap <= a.box.max[k]))
        up[find(j)] = find(i);
    }
  });
  const sums = new Map();
  items.forEach(({ triangles }, i) => sums.set(find(i), (sums.get(find(i)) ?? 0) + triangles));
  const body = [...sums].sort((a, b) => b[1] - a[1])[0]?.[0];
  return new Set(items.filter(({ piece }, i) => piece && find(i) !== body).map(({ piece }) => piece));
}

/**
 * How much of a model's surface is thinner than `limit`: points spread evenly over it look inward, against the way
 * their triangle faces, for the far side of the same part. `parts` are lists of corners. Resolves with the `share` of
 * the points under which the far side lies nearer than the limit, the parts that have most of them, and the place of
 * the thinnest; a part whose triangles are one sheet has no far side and counts as not thin.
 */
export function thinPlaces(parts, limit, samples = 1600) {
  const areas = parts.map(positions => {
    const sums = new Float64Array(positions.length / 9);
    let sum = 0;
    for (let f = 0; f < sums.length; f++) {
      const n = normalOf(positions, f);
      sum += Number.isFinite(n[3]) ? n[3] : 0;
      sums[f] = sum;
    }
    return { sums, area: sum };
  });
  const total = areas.reduce((sum, { area }) => sum + area, 0);
  const result = { limit, share: 0, thinnest: null, at: null, parts: [] };
  if (!(total > 0) || !(limit > 0)) return result;
  let taken = 0;
  let thin = 0;
  let before = 0;
  parts.forEach((positions, index) => {
    const { sums, area } = areas[index];
    // The points fall on the parts by their area, and the rounding never loses one: each part takes up to its end.
    const until = Math.round(((before + area) / total) * samples);
    before += area;
    const wanted = until - taken;
    if (wanted <= 0) return;
    const nearby = gridOf(positions);
    let found = 0;
    let face = 0;
    for (let i = 0; i < wanted; i++) {
      const target = ((i + 0.5) / wanted) * area;
      while (face < sums.length - 1 && sums[face] < target) face++;
      const n = normalOf(positions, face);
      if (!(n[3] > 0)) continue;
      // Two irrational steps spread the points inside their triangles without a random number: a look is repeatable.
      let u = (i * 0.7548776662466927 + 0.5) % 1;
      let v = (i * 0.5698402909980532 + 0.5) % 1;
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const o = face * 9;
      const p = [0, 1, 2].map(
        k => positions[o + k] * (1 - u - v) + positions[o + 3 + k] * u + positions[o + 6 + k] * v
      );
      const depth = farSide(positions, nearby(p, limit), face, p, n, limit);
      if (depth === null) continue;
      found++;
      if (result.thinnest === null || depth < result.thinnest) {
        result.thinnest = depth;
        result.at = p;
      }
    }
    taken = until;
    thin += found;
    if (found) result.parts.push({ index, share: found / wanted, found });
  });
  result.share = thin / Math.max(1, taken);
  result.parts.sort((a, b) => b.found - a.found);
  return result;
}

/** A triangle's unit normal, and its area as the fourth number. */
function normalOf(p, face) {
  const o = face * 9;
  const [ux, uy, uz] = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]];
  const [vx, vy, vz] = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
  const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const length = Math.hypot(x, y, z);
  return length > 0 ? [x / length, y / length, z / length, length / 2] : [0, 0, 0, 0];
}

/** Which triangles of a part may lie near a point: a coarse grid of the boxes they take. */
function gridOf(positions) {
  const box = boxOf(positions);
  const count = positions.length / 9;
  const side = Math.max(1, Math.min(32, Math.ceil(Math.sqrt(count / 4))));
  const size = sizeOf(box).map(v => Math.max(1e-9, v));
  const cell = (value, k) => Math.max(0, Math.min(side - 1, Math.floor(((value - box.min[k]) / size[k]) * side)));
  const cells = new Map();
  for (let f = 0; f < count; f++) {
    const own = boxOf(positions.subarray(f * 9, f * 9 + 9));
    if (!own) continue;
    const from = own.min.map(cell);
    const to = own.max.map(cell);
    for (let z = from[2]; z <= to[2]; z++)
      for (let y = from[1]; y <= to[1]; y++)
        for (let x = from[0]; x <= to[0]; x++) {
          const key = x + side * (y + side * z);
          const list = cells.get(key);
          if (list) list.push(f);
          else cells.set(key, [f]);
        }
  }
  return (point, reach) => {
    const from = point.map((v, k) => cell(v - reach, k));
    const to = point.map((v, k) => cell(v + reach, k));
    const near = new Set();
    for (let z = from[2]; z <= to[2]; z++)
      for (let y = from[1]; y <= to[1]; y++)
        for (let x = from[0]; x <= to[0]; x++) for (const f of cells.get(x + side * (y + side * z)) ?? []) near.add(f);
    return near;
  };
}

/** How far below the point `p` of `face` the far side lies, no farther than `limit`; null when it does not. */
function farSide(positions, faces, face, p, n, limit) {
  const [dx, dy, dz] = [-n[0], -n[1], -n[2]];
  let best = null;
  for (const f of faces) {
    if (f === face) continue;
    const o = f * 9;
    const [ax, ay, az] = [positions[o], positions[o + 1], positions[o + 2]];
    const [ex, ey, ez] = [positions[o + 3] - ax, positions[o + 4] - ay, positions[o + 5] - az];
    const [gx, gy, gz] = [positions[o + 6] - ax, positions[o + 7] - ay, positions[o + 8] - az];
    const [hx, hy, hz] = [dy * gz - dz * gy, dz * gx - dx * gz, dx * gy - dy * gx];
    const det = ex * hx + ey * hy + ez * hz;
    // Only a triangle that faces away, the way the ray leaves the body: the determinant of one it enters is positive.
    if (!(det < 0)) continue;
    const [sx, sy, sz] = [p[0] - ax, p[1] - ay, p[2] - az];
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const [qx, qy, qz] = [sy * ez - sz * ey, sz * ex - sx * ez, sx * ey - sy * ex];
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (gx * qx + gy * qy + gz * qz) / det;
    if (t > limit * 1e-4 && t <= limit && (best === null || t < best)) best = t;
  }
  return best;
}
