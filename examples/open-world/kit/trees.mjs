// SPDX-License-Identifier: Apache-2.0
// Trees made in code at three levels of detail: a trunk and boughs as tapering tubes, and a crown of cards cut to the
// outline of the twig that is painted on them. All levels grow from one skeleton, so a tree keeps its shape when the
// level changes: a coarser one leaves out thin boughs and most cards, and makes the cards that stay larger. A fourth
// model, solid lumps where the leaves are, is for shadow maps alone.

const UP = [0, 1, 0];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => {
  const length = Math.hypot(...a) || 1;
  return a.map(value => value / length);
};
/** `v` turned about the unit vector `axis`. */
function turn(v, axis, angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    side = cross(axis, v),
    along = (axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2]) * (1 - c);
  return v.map((value, i) => value * c + side[i] * s + axis[i] * along);
}
const aside = v => unit(cross(v, Math.abs(v[1]) > 0.9 ? [1, 0, 0] : UP));

/** What sets one kind of tree apart. Lengths are shares of the height. */
export const TREE_KINDS = {
  oak: {
    height: 11,
    trunk: { length: 0.5, radius: 0.034, bend: 0.25 },
    boughs: [
      { count: 8, from: 0.32, length: 0.36, angle: 0.95, rise: 0.25, radius: 0.5 },
      { count: 6, from: 0.3, length: 0.17, angle: 0.8, rise: 0.12, radius: 0.45 },
      { count: 3, from: 0.4, length: 0.08, angle: 0.7, rise: 0, radius: 0.5 }
    ],
    cards: { perTip: 3, size: 0.085, droop: 0.1 },
    cuts: [0.45, 0.4, 0.42],
    bark: [98, 82, 66],
    leaf: { color: [64, 92, 38], shape: 0.55, count: 23, length: 0.15 }
  },
  birch: {
    height: 13,
    trunk: { length: 0.86, radius: 0.013, bend: 0.1 },
    boughs: [
      { count: 22, from: 0.28, length: 0.2, angle: 0.75, rise: 0.2, radius: 0.4 },
      { count: 6, from: 0.3, length: 0.09, angle: 0.9, rise: -0.5, radius: 0.5 }
    ],
    cards: { perTip: 3, size: 0.06, droop: 0.5 },
    cuts: [0.4, 0.36, 0.38],
    bark: [205, 200, 190],
    leaf: { color: [92, 114, 46], shape: 0.75, count: 26, length: 0.115 }
  },
  spruce: {
    height: 16,
    trunk: { length: 0.98, radius: 0.016, bend: 0.03 },
    whorls: { count: 44, from: 0.09, boughs: 8, length: 0.2, droop: 0.45 },
    cards: { size: 0.055 },
    cuts: [0.36, 0.26, 0.24],
    bark: [92, 74, 60],
    leaf: { needles: true, color: [40, 68, 44] }
  }
};

/** A twig with leaves, or a spray of needles, painted on nothing: RGBA bytes with coverage in alpha. */
function paintTwig(random, { color, shape = 0.5, count = 14, length = 0.2, needles = false }, size) {
  const data = new Uint8Array(size * size * 4),
    edge = new Float32Array(size * size).fill(-1);
  const dab = (x, y, angle, long, wide, tint, pointed) => {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      reach = Math.ceil(long * size) + 1;
    const cx = Math.round(x * size),
      cy = Math.round(y * size);
    for (let j = Math.max(0, cy - reach); j < Math.min(size, cy + reach); j++)
      for (let i = Math.max(0, cx - reach); i < Math.min(size, cx + reach); i++) {
        const dx = (i + 0.5) / size - x,
          dy = (j + 0.5) / size - y,
          along = (dx * c + dy * s) / long,
          over = (-dx * s + dy * c) / wide;
        if (along < 0 || along > 1) continue;
        // A leaf is widest near its foot and runs out to a point.
        const width = pointed ? Math.sin(Math.PI * along ** 0.75) : 1 - along * 0.6,
          inside = width - Math.abs(over);
        if (inside <= 0) continue;
        const at = j * size + i,
          vein = Math.abs(over) < 0.06 ? 1.18 : 1 - 0.12 * Math.abs(Math.sin(along * 22 + Math.abs(over) * 5));
        edge[at] = inside;
        for (let k = 0; k < 3; k++) data[at * 4 + k] = Math.min(255, tint[k] * vein * (0.86 + 0.28 * along));
        data[at * 4 + 3] = 255;
      }
  };
  const shade = () => {
    const light = 0.75 + random() * 0.5,
      warm = (random() - 0.5) * 26;
    return [color[0] * light + warm, color[1] * light, color[2] * light - warm * 0.3];
  };
  const wood = [78, 62, 44];
  if (needles) {
    // Three stems side by side with needles on either hand.
    for (const [x, lean, tall] of [
      [0.5, 0, 0.94],
      [0.45, -0.42, 0.62],
      [0.55, 0.42, 0.62]
    ]) {
      const steps = Math.round(70 * tall);
      for (let i = 0; i < steps; i++) {
        const t = i / steps,
          px = x + Math.sin(lean) * t * tall,
          py = 0.02 + Math.cos(lean) * t * tall + (lean === 0 ? 0 : 0.12);
        for (const side of [-1, 1])
          dab(
            px,
            py,
            Math.PI / 2 - lean + side * (0.75 + random() * 0.4),
            0.13 * (1 - t * 0.55),
            0.014,
            shade(),
            false
          );
      }
    }
  } else {
    for (let i = 0; i < 40; i++) dab(0.5, 0.02 + i * 0.018, Math.PI / 2, 0.03, 0.009, wood, false);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count,
        side = i % 2 === 0 ? 1 : -1,
        spread = i === count - 1 ? 0 : side * (0.55 + random() * 0.75) * (1.2 - t * 0.5);
      const x = 0.5 + side * 0.12 * random() * (1 - t),
        y = 0.1 + t * 0.62;
      dab(x, y, Math.PI / 2 - spread, length * (1.1 - Math.abs(t - 0.4)) * 1.5, length * shape * 0.5, shade(), true);
    }
  }
  return data;
}

/** The outline of what is painted: for eight directions the line just outside it, joined into a polygon. */
function outline(data, size) {
  const sides = 8,
    reach = new Float64Array(sides).fill(-Infinity);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (data[(y * size + x) * 4 + 3] === 0) continue;
      for (let i = 0; i < sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        reach[i] = Math.max(
          reach[i],
          ((x + 0.5) / size - 0.5) * Math.cos(angle) + ((y + 0.5) / size - 0.5) * Math.sin(angle)
        );
      }
    }
  return Array.from(reach, (r, i) => {
    const j = (i + 1) % sides,
      a = (i / sides) * Math.PI * 2,
      b = (j / sides) * Math.PI * 2,
      d = Math.sin(b - a),
      p = r + 1.5 / size,
      q = reach[j] + 1.5 / size;
    return [(p * Math.sin(b) - q * Math.sin(a)) / d, (q * Math.cos(a) - p * Math.cos(b)) / d].map(value =>
      Math.min(0.5, Math.max(-0.5, value))
    );
  });
}

/** The skeleton: tubes as lists of [point, radius] with the order of the bough, and the tips that carry cards. */
function grow(kind, random) {
  const { height } = kind,
    tubes = [],
    tips = [];
  const limb = (from, direction, length, radius, order, bend, rise) => {
    const steps = order === 0 ? 8 : 4,
      points = [];
    let at = from,
      way = direction;
    for (let i = 0; i <= steps; i++) {
      points.push([at, radius * (1 - (i / steps) * (order === 0 ? 0.75 : 0.65))]);
      const side = aside(way);
      way = unit(add(turn(turn(way, side, (random() - 0.5) * bend), way, 0), UP, rise / steps));
      way = turn(way, unit(add(side, cross(way, side), random() * 2 - 1)), (random() - 0.5) * bend);
      at = add(at, way, length / steps);
    }
    tubes.push({ points, order });
    return points;
  };
  const along = (points, t) => {
    const at = Math.min(points.length - 1.001, t * (points.length - 1)),
      i = Math.floor(at),
      [a, ra] = points[i],
      [b, rb] = points[i + 1];
    return {
      at: a.map((value, axis) => value + (b[axis] - value) * (at - i)),
      radius: ra + (rb - ra) * (at - i),
      way: unit(add(b, a, -1))
    };
  };
  const trunk = limb(
    [0, -0.02 * height, 0],
    UP,
    kind.trunk.length * height,
    kind.trunk.radius * height,
    0,
    kind.trunk.bend,
    0.4
  );
  if (kind.whorls) {
    const { count, from, boughs, length, droop } = kind.whorls;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1),
        place = along(trunk, from + (1 - from) * t * 0.99),
        long = length * height * (1 - t) ** 0.75 + 0.05 * height,
        many = Math.max(4, Math.round(boughs * (1 - t * 0.4)));
      for (let j = 0; j < many; j++) {
        const around = ((j + random() * 0.6) / many) * Math.PI * 2 + i * 2.4,
          fall = droop * (1 - t) - 0.25 * t + (random() - 0.5) * 0.15,
          way = unit([Math.cos(around), -fall, Math.sin(around)]);
        tips.push({ at: place.at, way, length: long * (0.8 + random() * 0.35), spray: true, rank: random() });
      }
    }
    // The leader at the very top.
    tips.push({ at: along(trunk, 0.94).at, way: UP, length: 0.07 * height, spray: true, rank: -1 });
    return { tubes, tips };
  }
  const branch = (parent, order) => {
    const plan = kind.boughs[order - 1];
    if (!plan) return;
    const phase = random() * 6;
    for (let i = 0; i < plan.count; i++) {
      const t = plan.from + (1 - plan.from) * ((i + 0.3 + random() * 0.5) / plan.count),
        place = along(parent, t),
        around = i * 2.4 + phase + random() * 0.6,
        side = turn(aside(place.way), place.way, around),
        way = unit(turn(place.way, side, plan.angle * (0.75 + random() * 0.45)));
      // Lower boughs of a broad crown are longer.
      const long = plan.length * height * (order === 1 ? 1.15 - 0.55 * t : 0.8 + random() * 0.4);
      const points = limb(place.at, way, long, place.radius * plan.radius, order, 0.45, plan.rise);
      if (order === kind.boughs.length) {
        for (let k = 0; k < kind.cards.perTip; k++) {
          const tip = along(points, 0.45 + (0.55 * (k + random() * 0.6)) / kind.cards.perTip),
            lean = turn(tip.way, turn(aside(tip.way), tip.way, random() * 6.283), 0.4 + random() * 0.5);
          tips.push({ at: tip.at, way: unit(add(lean, UP, -kind.cards.droop)), length: 0, rank: random() });
        }
      } else branch(points, order + 1);
    }
  };
  branch(trunk, 1);
  return { tubes, tips };
}

/**
 * One tree. `levels` holds three times a geometry with two groups and its materials, bark and leaves, finest first:
 * about 10,000, 3,000 and 500 triangles. `shadow` is a solid of about 100 triangles that throws nearly the same shadow.
 */
export function createTree(W, { kind = 'oak', seed = 1, seeded, height } = {}) {
  const plan = TREE_KINDS[kind];
  if (!plan) throw new Error(`No tree named "${kind}"; there are: ${Object.keys(TREE_KINDS).join(', ')}`);
  const random = seeded(seed * 97 + 13),
    size = 256,
    twig = paintTwig(random, plan.leaf, size),
    hull = outline(twig, size),
    { tubes, tips } = grow(plan, random),
    grown = (height ?? plan.height) / plan.height;
  const map = new W.Texture3D(
    { width: size, height: size, data: fillEmpty(twig, size) },
    { wrapS: 'clamp', wrapT: 'clamp', anisotropy: 4 }
  );
  const bark = W.createStandardMaterial3D({ map: barkMap(W, random, plan.bark, kind === 'birch'), roughness: 0.95 }),
    // Smaller copies of the picture blur leaf and gap into one grey: the farther a level is seen from, the lower the cut
    // that still leaves the crown as dense as it is near by.
    leaves = plan.cuts.map(alphaCutoff =>
      W.createStandardMaterial3D({ map, alphaMode: 'mask', alphaCutoff, roughness: 0.75, vertexColors: true })
    );
  // Leaves are lit as parts of the crown's rounded mass, not as single cards, which would glitter.
  let low = Infinity,
    high = -Infinity;
  for (const { at } of tips) {
    low = Math.min(low, at[1]);
    high = Math.max(high, at[1]);
  }
  const heart = [0, low + (high - low) * (plan.whorls ? 0.25 : 0.4), 0];
  const levels = [
    { keep: 1, sprays: 1, grow: 1, rings: [9, 5, 4, 3], hull: 8, order: 3 },
    { keep: 0.45, sprays: 0.5, grow: 1.42, rings: [6, 4, 0, 0], hull: 8, order: 1 },
    { keep: 0.24, sprays: 0.42, grow: 1.85, rings: [5, 0, 0, 0], hull: 4, order: 0 }
  ].map((level, index) => {
    const positions = [],
      normals = [],
      uvs = [],
      colors = [],
      indices = [];
    const vertex = (p, n, u, v, tint) => {
      positions.push(p[0] * grown, p[1] * grown, p[2] * grown);
      normals.push(...n);
      uvs.push(u, v);
      colors.push(tint, tint, tint);
      return positions.length / 3 - 1;
    };
    for (const { points, order } of tubes) {
      const sides = level.rings[order];
      if (order > level.order || !sides) continue;
      let hand = aside(unit(add(points[1][0], points[0][0], -1))),
        run = 0;
      const step = order === 0 && level.keep < 0.2 ? 2 : 1;
      let before;
      for (let i = 0; i < points.length; i += step) {
        const [at, radius] = points[i],
          way = unit(add(points[Math.min(i + 1, points.length - 1)][0], points[Math.max(i - 1, 0)][0], -1));
        hand = unit(cross(way, cross(hand, way)));
        const other = cross(way, hand),
          first = positions.length / 3;
        for (let k = 0; k <= sides; k++) {
          const angle = (k / sides) * Math.PI * 2,
            out = hand.map((value, axis) => value * Math.cos(angle) + other[axis] * Math.sin(angle)),
            // Roots widen the foot.
            wide = radius * (order === 0 && i === 0 ? 1.7 : 1);
          vertex(add(at, out, wide), out, k / sides, run, 1);
        }
        if (before !== undefined)
          for (let k = 0; k < sides; k++)
            indices.push(before + k, before + k + 1, first + k + 1, before + k, first + k + 1, first + k);
        before = first;
        if (i + step < points.length) run += Math.hypot(...add(points[i + step][0], at, -1)) / (plan.height * 0.12);
      }
    }
    const wood = indices.length;
    // Both windings share their vertices: a two-sided material would turn the normal round on the far side and light
    // half of the leaves from below.
    const twoSided = spots => {
      for (let k = 2; k < spots.length; k++)
        indices.push(spots[0], spots[k - 1], spots[k], spots[0], spots[k], spots[k - 1]);
    };
    const card =
      level.hull === 8
        ? hull
        : [
            [-0.5, -0.5],
            [0.5, -0.5],
            [0.5, 0.5],
            [-0.5, 0.5]
          ];
    for (const tip of tips) {
      if (tip.rank > (tip.spray ? level.sprays : level.keep)) continue;
      const wide = plan.cards.size * plan.height * level.grow * 2,
        flat = unit(cross(tip.way, UP)),
        spin = tip.spray ? 0.25 * Math.sin(tip.rank * 90) : tip.rank * 900;
      const right = turn(Math.hypot(...cross(tip.way, UP)) < 0.01 ? [1, 0, 0] : flat, tip.way, spin),
        tall = tip.spray ? tip.length * (1 + (level.grow - 1) * 0.12) : wide;
      const span = tip.spray ? tall * 0.62 * (1 + (level.grow - 1) * 0.55) : wide;
      // A larger card starts farther back on its twig, so that the crown does not swell.
      const back = tip.spray ? 0 : (wide * (1 - 1 / level.grow)) / 2;
      const spots = card.map(([u, v]) => {
        const reach = v + 0.5,
          // A spray hangs down toward its tip.
          sag = tip.spray ? -0.16 * reach * reach * tall : 0,
          p = add(add(add(tip.at, right, u * span), tip.way, reach * tall - back), UP, sag);
        const n = unit(add(unit(add(p, heart, -1).map((value, axis) => value * (axis === 1 ? 0.8 : 1))), UP, 0.25));
        const deep = Math.min(
          1,
          Math.hypot(p[0], (p[1] - heart[1]) * 0.8, p[2]) / (plan.height * (plan.whorls ? 0.2 : 0.3))
        );
        // The inside of a crown gets less of the sky.
        return vertex(p, n, u + 0.5, v + 0.5, 0.45 + 0.55 * deep);
      });
      twoSided(spots);
      if (tip.spray && level.keep > 0.2) {
        // A second spray across the first gives a bough of needles its thickness.
        const down = cross(right, tip.way),
          again = card.map(([u, v]) => {
            const reach = v + 0.5,
              p = add(
                add(add(tip.at, down, u * span * 0.6), tip.way, reach * tall * 0.95),
                UP,
                -0.16 * reach * reach * tall
              );
            return vertex(p, unit(add(add(p, heart, -1), UP, plan.height * 0.05)), u + 0.5, v + 0.5, 0.6 + 0.3 * reach);
          });
        twoSided(again);
      }
    }
    const geometry = W.createGeometry3D({ positions, normals, uvs, colors, indices });
    geometry.addGroup(0, wood, 0);
    geometry.addGroup(wood, indices.length - wood, 1);
    return { geometry, material: [bark, leaves[index]] };
  });
  const shadow = { geometry: solid(W, plan, tubes[0].points, tips, grown), material: W.createStandardMaterial3D({}) };
  return { kind, height: plan.height * grown, levels, shadow };
}

/** Closed lumps in place of the leaves and a stick for the trunk: cones of needles, or balls of leaves. */
function solid(W, plan, trunk, tips, grown) {
  const positions = [],
    indices = [];
  /** A closed body of revolution around `axis` lines: rings of [centre, radius], pointed where the radius is 0. */
  const body = (rings, sides, spin = 0) => {
    const first = positions.length / 3;
    for (const [at, radius] of rings)
      for (let k = 0; k < sides; k++) {
        const angle = ((k + spin) / sides) * Math.PI * 2;
        positions.push(at[0] + Math.cos(angle) * radius, at[1], at[2] + Math.sin(angle) * radius);
      }
    for (let r = 0; r + 1 < rings.length; r++)
      for (let k = 0; k < sides; k++) {
        const a = first + r * sides + k,
          b = first + r * sides + ((k + 1) % sides);
        if (rings[r][1] > 0) indices.push(a, a + sides, b);
        if (rings[r + 1][1] > 0) indices.push(b, a + sides, b + sides);
      }
  };
  const top = trunk.length - 1;
  body(
    [0, Math.floor(top / 2), top].map((i, at) => [trunk[i][0], at === 2 ? 0 : trunk[i][1]]),
    4
  );
  if (plan.whorls) {
    const reach = tips.filter(tip => tip.way !== UP),
      low = plan.whorls.from * plan.height,
      tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const from = low + ((plan.height - low) * i) / tiers,
        to = low + ((plan.height - low) * (i + 1.5)) / tiers,
        own = reach.filter(({ at }) => at[1] >= from && at[1] < to);
      if (own.length === 0) continue;
      const wide =
          (0.82 * own.reduce((sum, tip) => sum + tip.length * Math.hypot(tip.way[0], tip.way[2]), 0)) / own.length,
        sink = own.reduce((sum, tip) => sum + tip.length * tip.way[1], 0) / own.length;
      body(
        [
          [[0, from + sink, 0], 0],
          [[0, from + sink, 0], wide],
          [[0, Math.min(to, trunk[top][0][1]), 0], 0]
        ],
        6,
        i / 2
      );
    }
  } else {
    // The tips gather around the nearest of a few of them; what gathers makes one ball.
    const many = 9;
    let hearts = Array.from({ length: many }, (_, i) => tips[Math.floor(((i + 0.5) / many) * tips.length)].at),
      groups;
    for (let pass = 0; pass < 6; pass++) {
      groups = hearts.map(() => []);
      for (const { at } of tips) {
        let nearest = 0,
          best = Infinity;
        hearts.forEach((heart, index) => {
          const far = Math.hypot(...add(at, heart, -1));
          if (far < best) [best, nearest] = [far, index];
        });
        groups[nearest].push(at);
      }
      hearts = hearts.map((heart, index) => {
        const own = groups[index];
        return own.length === 0 ? heart : own.reduce((sum, at) => add(sum, at, 1 / own.length), [0, 0, 0]);
      });
    }
    hearts.forEach((heart, index) => {
      const own = groups[index];
      if (own.length === 0) return;
      const wide =
          Math.sqrt(own.reduce((sum, at) => sum + (at[0] - heart[0]) ** 2 + (at[2] - heart[2]) ** 2, 0) / own.length) +
          plan.cards.size * plan.height * 0.7,
        tall =
          Math.sqrt(own.reduce((sum, at) => sum + (at[1] - heart[1]) ** 2, 0) / own.length) * 1.4 +
          plan.cards.size * plan.height * 0.6;
      body(
        [
          [add(heart, UP, -tall), 0],
          [heart, wide],
          [add(heart, UP, tall), 0]
        ],
        6,
        index / 3
      );
    });
  }
  const geometry = W.createGeometry3D({ positions: positions.map(value => value * grown), indices });
  geometry.computeNormals();
  return geometry;
}

/** Texels without paint take the mean of the painted ones, or smaller copies of the picture get dark rims. */
function fillEmpty(data, size) {
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < size * size; i++)
    if (data[i * 4 + 3]) {
      for (let c = 0; c < 3; c++) sum[c] += data[i * 4 + c];
      count++;
    }
  for (let i = 0; i < size * size; i++)
    if (!data[i * 4 + 3]) for (let c = 0; c < 3; c++) data[i * 4 + c] = sum[c] / count;
  return data;
}

function barkMap(W, random, color, banded) {
  const size = 128,
    data = new Uint8Array(size * size * 4),
    columns = Float32Array.from({ length: 16 }, random),
    marks = Float32Array.from({ length: 24 * 3 }, random);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sway = Math.sin((y / size) * Math.PI * 4 + columns[(x >> 3) % 16] * 6) * 2,
        ridge = Math.abs((((x + sway + size) / 8) % 1) - 0.5) * 2;
      let light = banded ? 0.94 + random() * 0.08 : 0.55 + 0.5 * ridge + random() * 0.12;
      if (banded)
        for (let i = 0; i < 24; i++) {
          const dy = Math.abs(y / size - marks[i * 3]),
            dx = Math.abs(x / size - marks[i * 3 + 1]);
          if (dy < 0.008 + marks[i * 3 + 2] * 0.01 && dx < 0.05 + marks[i * 3 + 2] * 0.14) light = 0.22;
        }
      for (let c = 0; c < 3; c++) data[(y * size + x) * 4 + c] = Math.min(255, color[c] * light);
      data[(y * size + x) * 4 + 3] = 255;
    }
  return new W.Texture3D({ width: size, height: size, data }, { anisotropy: 4 });
}
