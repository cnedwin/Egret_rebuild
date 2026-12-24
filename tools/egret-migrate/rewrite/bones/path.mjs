// SPDX-License-Identifier: Apache-2.0
// A path constraint lays bones along a curve. This gives them the places and turns that the Egret 5 runtime gave them,
// as measured, with what it did in its own way: how long it takes a curve to be, and which way a bone faces on it.

import { apply, multiply, turnOf, wrapAngle } from './matrix.mjs';

const RAD = Math.PI / 180;
/** The matrix of a turn alone. */
const turned = angle => [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];

/** Points of a curve at `count` steps of the same share, and how long the lines between them are all together. */
function measured([a, b, c, d], count) {
  const at = t => {
      const u = 1 - t;
      return [0, 1].map(k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
    },
    ends = [];
  let before = a,
    sum = 0;
  for (let i = 1; i <= count; i++) {
    const p = at(i / count);
    ends.push((sum += Math.hypot(p[0] - before[0], p[1] - before[1])));
    before = p;
  }
  return { at, ends, sum };
}
/** Which of the stretches that end at `ends` a distance falls in, and how far into it, as a share. */
function within(ends, distance) {
  let i = 0;
  while (i < ends.length - 1 && distance > ends[i]) i++;
  const from = i ? ends[i - 1] : 0,
    span = ends[i] - from;
  return [i, span ? Math.min(1, (distance - from) / span) : 0];
}

/**
 * A path as something to walk on. `points` has three for each knot: the handle before it, the knot, the handle behind it.
 * `at(distance)` tells a place and the way that a bone faces there.
 */
export function trail({ closed, even, lengths }, points) {
  const knots = Math.floor(points.length / 6),
    p = i => [points[(i % (knots * 3)) * 2], points[(i % (knots * 3)) * 2 + 1]],
    curves = Array.from({ length: closed ? knots : Math.max(0, knots - 1) }, (_, k) =>
      [1, 2, 3, 4].map(i => p(k * 3 + i))
    );
  if (!curves.length) return null;
  // At an even pace the runtime measures the curves as they are, with four lines each. Otherwise the file says their ends.
  let sum = 0;
  const known = !even && lengths?.length >= curves.length,
    ends = known ? lengths.slice(0, curves.length) : curves.map(c => (sum += measured(c, 4).sum)),
    length = ends.at(-1);
  // Where a ring closes, the runtime takes the second half of the curve that it used before instead of the way back.
  let shape = null,
    held = -1;
  return {
    length,
    at(distance) {
      const inside = closed ? ((distance % length) + length) % length : Math.max(0, Math.min(length, distance)),
        [k, share] = within(ends, inside);
      if (k !== held)
        shape = known && k === knots - 1 && shape ? [...curves[k].slice(0, 2), ...shape.slice(2)] : curves[k];
      held = k;
      const curve = measured(shape, 10);
      let t = share;
      if (!known) {
        const [i, rest] = within(curve.ends, share * curve.sum);
        t = (i + rest) / 10;
      }
      // On a knot it faces along the x axis, elsewhere the way that the next knot lies from the origin of the figure.
      const next = shape[3],
        onKnot = (t === 0 || t === 1) && (closed || inside === distance);
      return { place: curve.at(t), turn: onKnot ? 0 : Math.atan2(next[1], next[0]) };
    }
  };
}

/**
 * Lays the bones of the constraint `c` along its path. `world` has the matrices without it; `place(i)` works out that of
 * a bone anew from the one above it. `mirrored` says that the bone of the path is turned inside out.
 */
export function follow(c, path, { bones, world, place, mirrored }) {
  const chain = c.turn !== 'tangent',
    stretch = c.turn === 'chainscale',
    byLength = stretch || c.gaps === 'length',
    grown = i => Math.hypot(world[i][0], world[i][1]) * bones[i].length,
    sizes = c.bones.map(grown),
    share = c.gaps === 'percent' ? path.length : 1,
    spots = [];
  let distance = c.position * (c.byShare ? path.length : 1);
  for (let k = 0; k < c.bones.length + (chain ? 1 : 0); k++) {
    // The gap to a bone is the length of the one before it, as it is drawn, and what the constraint adds.
    if (!byLength) distance += c.spacing * share;
    else if (k) {
      const length = bones[c.bones[k - 1]].length;
      distance += share * (length ? ((length + c.spacing) * sizes[k - 1]) / length : c.spacing);
    }
    spots.push(path.at(distance));
  }
  const offset = c.offset * (mirrored ? -RAD : RAD),
    tips = c.turn === 'chain' && !c.offset;
  let [x, y] = spots[0].place;
  c.bones.forEach((i, k) => {
    // Bones whose length counts for a gap were worked out before any of them was laid. Along a tangent the last has none.
    if (k && !(byLength && (chain || k < c.bones.length - 1))) place(i);
    let [a, b, cx, d, tx, ty] = world[i];
    tx += (x - tx) * c.moves;
    ty += (y - ty) * c.moves;
    const next = spots[k + 1]?.place,
      [dx, dy] = next ? [next[0] - x, next[1] - y] : [0, 0];
    if (stretch && sizes[k]) {
      const by = (Math.hypot(dx, dy) / sizes[k] - 1) * c.turns + 1;
      a *= by;
      b *= by;
    }
    if (next) [x, y] = next;
    if (c.turns > 0) {
      let r = (chain ? Math.atan2(dy, dx) : spots[k].turn) - turnOf([a, b]);
      if (tips) {
        // The next bone begins where this one ends, which lies beside the path in a bend.
        const [tipX, tipY] = apply(turned(r), a * bones[i].length, b * bones[i].length);
        x += (tipX - dx) * c.turns;
        y += (tipY - dy) * c.turns;
      } else r += offset;
      r = wrapAngle(r) * c.turns;
      [a, b, cx, d] = multiply(turned(r), [a, b, cx, d, 0, 0]);
    }
    world[i] = [a, b, cx, d, tx, ty];
  });
}
/** Where the points of a path are: each with the bones that pull it, or all with the bone of the slot. */
export const pointsOf = (path, world, bone) =>
  path.influences
    ? path.influences.flatMap(list => {
        const at = [0, 0];
        for (const { bone: i, weight, x, y } of list) {
          const q = apply(world[i], x, y);
          at[0] += q[0] * weight;
          at[1] += q[1] * weight;
        }
        return at;
      })
    : Array.from({ length: path.vertices.length / 2 }, (_, i) =>
        apply(world[bone], path.vertices[i * 2], path.vertices[i * 2 + 1])
      ).flat();
