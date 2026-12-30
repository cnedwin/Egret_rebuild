// SPDX-License-Identifier: Apache-2.0
// A bust made in code for looking at character shading close up: a head with eyes, ears and a hand, hair in cards, a
// silk robe, and every map their materials take. Lengths are in metres, the head's middle is the origin, +Y is up and
// the face looks along +Z. Nothing here depends on a renderer: each part is plain arrays.

const TAU = Math.PI * 2;
const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bell = (x, width) => Math.exp(-((x / width) ** 2));
const unit = v => {
  const size = Math.hypot(...v) || 1;
  return [v[0] / size, v[1] / size, v[2] / size];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---------------------------------------------------------------------------------------------------------- Head
/** Where the eyeballs are, for the left one (+X), and how large. */
export const EYE = Object.freeze({ x: 0.031, y: 0.006, z: 0.0655, radius: 0.0125 });

const blend = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const carve = (a, b, k) => -blend(-a, b, k);
const ball = (x, y, z, cx, cy, cz, r) => Math.hypot(x - cx, y - cy, z - cz) - r;
const egg = (x, y, z, cx, cy, cz, rx, ry, rz) => {
  const px = (x - cx) / rx,
    py = (y - cy) / ry,
    pz = (z - cz) / rz,
    k0 = Math.hypot(px, py, pz),
    k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
const rod = (x, y, z, ax, ay, az, bx, by, bz, ra, rb) => {
  const vx = bx - ax,
    vy = by - ay,
    vz = bz - az,
    t = clamp(((x - ax) * vx + (y - ay) * vy + (z - az) * vz) / (vx * vx + vy * vy + vz * vz));
  return Math.hypot(x - ax - vx * t, y - ay - vy * t, z - az - vz * t) - mix(ra, rb, t);
};
/** The gap between the lids over the x and y of the left eye's middle: below 0 inside. */
const lidGap = (dx, dy) => {
  const y = dy - 0.0012 - dx * 0.12,
    // Two arcs that meet in corners; the upper is rounder.
    upper = Math.hypot(dx, y + 0.0178) - 0.0224,
    lower = Math.hypot(dx, y - 0.0205) - 0.0246;
  return Math.max(upper, lower);
};
/** Distance to the head, roughly. `plain` leaves the eyes and lips out, for a clean painted shadow. */
function headDistance(px, y, z, plain) {
  const x = Math.abs(px);
  let d = egg(x, y, z, 0, 0.037, -0.014, 0.0735, 0.083, 0.093);
  d = blend(d, egg(x, y, z, 0, -0.018, 0.022, 0.0605, 0.08, 0.064), 0.03);
  d = blend(d, egg(x, y, z, 0, -0.063, 0.031, 0.041, 0.034, 0.042), 0.032);
  d = blend(d, ball(x, y, z, 0, -0.09, 0.06, 0.0125), 0.026);
  d = blend(d, ball(x, y, z, 0.035, -0.02, 0.053, 0.025), 0.03);
  d = blend(d, rod(x, y, z, 0, 0.026, 0.0775, 0.043, 0.026, 0.06, 0.0085, 0.006), 0.02);
  d = blend(d, rod(x, y, z, 0, 0.016, 0.0795, 0, -0.026, 0.0965, 0.0048, 0.0066), 0.014);
  d = blend(d, ball(x, y, z, 0, -0.0285, 0.0985, 0.0072), 0.008);
  d = blend(d, ball(x, y, z, 0.0092, -0.0325, 0.0895, 0.0056), 0.007);
  if (plain) return carve(d, egg(x, y, z, 0.031, 0.005, 0.092, 0.019, 0.009, 0.012), 0.014);
  d = carve(d, ball(x, y, z, 0.0048, -0.0405, 0.0935, 0.0028), 0.003);
  d = blend(d, egg(x, y, z, 0.0062, -0.0545, 0.0815, 0.0115, 0.0042, 0.0078), 0.005);
  d = blend(d, egg(x, y, z, 0, -0.0637, 0.0815, 0.0125, 0.0052, 0.0082), 0.005);
  d = carve(d, rod(x, y, z, 0, -0.0588, 0.0905, 0.0185, -0.0578, 0.0785, 0.0016, 0.0009), 0.0034);
  d = carve(d, egg(x, y, z, 0.031, 0.007, 0.094, 0.021, 0.0125, 0.0145), 0.013);
  // The lids are a skin over the eyeball, and the gap between them goes down behind its surface.
  d = blend(d, ball(x, y, z, EYE.x, EYE.y, EYE.z, EYE.radius + 0.0016), 0.0045);
  const gap = Math.max(lidGap(x - EYE.x, y - EYE.y), EYE.z + 0.002 - z);
  return carve(d, Math.max(gap, -ball(x, y, z, EYE.x, EYE.y, EYE.z, EYE.radius - 0.0012)), 0.004);
}
const MIDDLE = [0, -0.012, 0.004];
/** The way from the head's middle to a place on its maps: `u` runs round from the back, `v` from the crown down. */
function headWay(u, v) {
  const q = u - 0.5,
    around = TAU * q - 0.72 * Math.sin(TAU * q),
    polar = Math.PI * v + 0.3 * Math.sin(TAU * v);
  return [Math.sin(around) * Math.sin(polar), Math.cos(polar), Math.cos(around) * Math.sin(polar)];
}
function headPlace(u, v, plain) {
  const way = headWay(u, v);
  let t = 0.17;
  for (let i = 0; i < 60; i++) {
    const d = headDistance(MIDDLE[0] + way[0] * t, MIDDLE[1] + way[1] * t, MIDDLE[2] + way[2] * t, plain);
    if (d < 5e-6) break;
    t -= d * 0.75;
  }
  return [MIDDLE[0] + way[0] * t, MIDDLE[1] + way[1] * t, MIDDLE[2] + way[2] * t];
}
function headNormal([x, y, z], plain, e = 0.0004) {
  const f = (a, b, c) => headDistance(a, b, c, plain);
  return unit([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]);
}

/** How high the hair begins at a place on the head: across the forehead, down the temples, round the ears. */
export const hairline = (x, z) => {
  const around = Math.abs(Math.atan2(x, z + 0.012));
  return 0.071 - 0.002 * Math.cos(around * 9) - 0.055 * step(0.45, 1.3, around) - 0.07 * step(1.45, 2.1, around);
};

/** A closed or open sheet of `columns` by `rows` cells from a function of (u, v), 0 to 1. */
function sheet(columns, rows, place, { normal, uv = (u, v) => [u, v], flip = false } = {}) {
  const out = { positions: [], normals: [], uvs: [], indices: [] },
    e = 5e-4;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const u = i / columns,
        v = j / rows,
        p = place(u, v);
      let n;
      if (normal) n = normal(p, u, v);
      else {
        const a = place(Math.min(u + e, 1), v),
          b = place(Math.max(u - e, 0), v),
          c = place(u, Math.min(v + e, 1)),
          d = place(u, Math.max(v - e, 0));
        n = unit(cross([c[0] - d[0], c[1] - d[1], c[2] - d[2]], [a[0] - b[0], a[1] - b[1], a[2] - b[2]]));
        if (flip) n = n.map(value => -value);
      }
      out.positions.push(...p);
      out.normals.push(...n);
      out.uvs.push(...uv(u, v, p));
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const at = j * (columns + 1) + i,
        below = at + columns + 1;
      if (flip) out.indices.push(at, at + 1, below, at + 1, below + 1, below);
      else out.indices.push(at, below, at + 1, at + 1, below, below + 1);
    }
  return out;
}
export const createHead = (cells = 320) =>
  sheet(cells, cells, (u, v) => headPlace(u, clamp(v, 1e-4, 1 - 1e-4)), { normal: p => headNormal(p) });

function fill(size, channels) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const pixel = channels((x + 0.5) / size, (y + 0.5) / size, x, y);
      for (let c = 0; c < 4; c++) data[(y * size + x) * 4 + c] = clamp(pixel[c] ?? 1) * 255 + 0.5;
    }
  return { width: size, height: size, data };
}
/** Smooth noise from 0 to 1. */
function noise(random, cells = 64) {
  const table = Float32Array.from({ length: cells * cells }, random),
    at = (x, y) => table[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
  return (x, y) => {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      s = step(0, 1, x - ix),
      t = step(0, 1, y - iy);
    return mix(mix(at(ix, iy), at(ix + 1, iy), s), mix(at(ix, iy + 1), at(ix + 1, iy + 1), s), t);
  };
}
const srgb = x => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);

/** Places over the head's maps, kept for the maps that are drawn by where they lie on the face. */
function places(size, plain) {
  const all = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) all.set(headPlace((x + 0.5) / size, (y + 0.5) / size, plain), (y * size + x) * 3);
  return (u, v) => {
    const fx = clamp(u * size - 0.5, 0, size - 1.001),
      fy = clamp(v * size - 0.5, 0, size - 1.001),
      i = (Math.floor(fy) * size + Math.floor(fx)) * 3,
      s = fx % 1,
      t = fy % 1,
      w = size * 3;
    return [0, 1, 2].map(c => mix(mix(all[i + c], all[i + 3 + c], s), mix(all[i + w + c], all[i + w + 3 + c], s), t));
  };
}
/**
 * The head's maps. `map`: skin, lips, brows, the line of the lashes, and the scalp in the colour of the hair.
 * `normalMap`: pores. `thicknessMap`: how thick (red, of 40 mm) and how bent (green, of 200 per metre) the flesh is.
 * `faceShadowMap`: how far round the head a light on its left (red) or right (green) may go before a spot is dark,
 * as (1 - cos angle) / 2; blue is where it holds.
 */
export function createHeadMaps(random, { skin = [0.76, 0.5, 0.38], hair = [0.02, 0.014, 0.012], size = 1024 } = {}) {
  const place = places(256),
    coarse = noise(random),
    fine = noise(random);
  const map = fill(size, (u, v) => {
    const p = place(u, v),
      x = Math.abs(p[0]),
      dx = x - EYE.x,
      dy = p[1] - EYE.y,
      front = step(0.02, 0.05, p[2]);
    const mottled = 0.94 + 0.12 * coarse(u * 40, v * 40) * fine(u * 173, v * 173);
    const color = skin.map(c => c * mottled);
    const tint = (to, share) => {
      for (let c = 0; c < 3; c++) color[c] = mix(color[c], to[c], clamp(share));
    };
    // Blood lies close under the cheeks, the tip of the nose and the rims of the eyes.
    const flush = [skin[0] * 0.98, skin[1] * 0.62, skin[2] * 0.58];
    tint(flush, front * 0.55 * bell(x - 0.04, 0.017) * bell(p[1] + 0.02, 0.016));
    tint(flush, front * 0.35 * bell(x, 0.012) * bell(p[1] + 0.029, 0.01));
    tint(flush, front * 0.4 * bell(dx, 0.02) * bell(dy + 0.002, 0.0095));
    const lipTop = -0.0503 - 0.0016 * bell(x, 0.0025) - 9 * Math.max(x - 0.005, 0) ** 1.7,
      lipLow = -0.0702 + 34 * x * x,
      lips =
        front * step(-0.0009, 0.0009, lipTop - p[1]) * step(-0.0009, 0.0011, p[1] - lipLow) * step(0.0222, 0.0195, x);
    tint([0.5, 0.095, 0.09], lips * (0.8 + 0.2 * fine(u * 700, v * 90)));
    tint([0.12, 0.02, 0.02], lips * bell(p[1] + 0.0586, 0.0015) * 0.9);
    const along = clamp((x - 0.012) / 0.036),
      brow = 0.0255 + 0.0055 * Math.sin(along * 2.2) - 0.0025 * along,
      thick = 0.0031 * (1 - 0.72 * along) * step(0.0095, 0.016, x) * step(0.05, 0.045, x);
    if (thick > 1e-5)
      tint(
        hair,
        front * step(1.25, 0.55, Math.abs(p[1] - brow) / thick) * (0.8 + 0.2 * fine(u * 900 + v * 500, v * 160))
      );
    const gap = lidGap(dx, dy);
    if (p[2] > 0.05) {
      tint([0.035, 0.018, 0.016], step(0.0021, 0.0006, gap) * step(-0.0015, 0.0012, dy - dx * 0.12));
      tint([0.3, 0.12, 0.1], 0.6 * step(0.0012, 0.0002, gap));
      tint(flush, 0.5 * bell(gap - 0.004, 0.0022) * step(0, 0.004, dy));
    }
    // Under the hair the scalp has its colour, so that no skin shows between the cards.
    const line = hairline(p[0], p[2]) + 0.005 * fine(u * 600, 3);
    tint(hair, step(line - 0.002, line + 0.009, p[1]) * 0.97);
    return color.map(srgb);
  });
  const height = (x, y) => {
    const u = x / size,
      v = y / size;
    return fine(u * 420, v * 420) * 0.6 + coarse(u * 190, v * 190) * 0.4;
  };
  const normalMap = fill(size, (_u, _v, x, y) => {
    const h = height(x, y),
      n = unit([(h - height(x + 1, y)) * 0.55, (h - height(x, y + 1)) * 0.55, 1]);
    return n.map(value => value * 0.5 + 0.5);
  });
  const thicknessMap = fill(256, (u, v) => {
    const p = place(u, v),
      n = headNormal(p),
      f = (x, y, z) => headDistance(x, y, z, false);
    let deep = 0.04;
    for (let t = 0.0015; t < 0.04; t += 0.0025)
      if (f(p[0] - n[0] * t, p[1] - n[1] * t, p[2] - n[2] * t) > 0) {
        deep = t;
        break;
      }
    const e = 0.0025,
      bent =
        (0.5 *
          (f(p[0] + e, p[1], p[2]) +
            f(p[0] - e, p[1], p[2]) +
            f(p[0], p[1] + e, p[2]) +
            f(p[0], p[1] - e, p[2]) +
            f(p[0], p[1], p[2] + e) +
            f(p[0], p[1], p[2] - e) -
            6 * f(...p))) /
        (e * e);
    return [deep / 0.04, clamp(Math.abs(bent), 6, 200) / 200, 0];
  });
  return { map, normalMap, thicknessMap, faceShadowMap: createFaceShadow() };
}
/** Turns a light round the head and keeps, for each spot, the last angle at which it is lit. */
function createFaceShadow(size = 128, turns = 40) {
  const last = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p = headPlace((x + 0.5) / size, (y + 0.5) / size, true),
        n = headNormal(p, true, 0.004);
      let angle = 0;
      const lit = turn => {
        const l = [Math.sin(turn), 0.12, Math.cos(turn)];
        let open = (dot(n, l) - 0.16) * 6; // light that only grazes counts as shade
        for (let t = 0.006; t < 0.09 && open > 0; t += 0.006) {
          const at = 0.0015 + t;
          open = Math.min(
            open,
            0.6 + (headDistance(p[0] + l[0] * at, p[1] + l[1] * at, p[2] + l[2] * at, true) / t) * 9
          );
        }
        return open;
      };
      let before = lit(0);
      for (let k = 1; k <= turns && before > 0; k++) {
        const now = lit((k / turns) * Math.PI);
        angle = ((k - 1 + (now > 0 ? 1 : before / (before - now))) / turns) * Math.PI;
        before = now;
      }
      last[y * size + x] = 0.5 - 0.5 * Math.cos(angle);
    }
  let soft = last;
  for (let pass = 0; pass < 3; pass++) {
    const from = soft;
    soft = from.map((_, i) => {
      let sum = 0;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1]
      ]) {
        const x = clamp((i % size) + dx, 0, size - 1),
          y = clamp(Math.floor(i / size) + dy, 0, size - 1);
        sum += from[y * size + x];
      }
      return sum / 9;
    });
  }
  return fill(size, (u, v, x, y) => {
    const p = headPlace(u, v, true),
      where = step(0.012, 0.035, p[2]) * step(-0.103, -0.096, p[1]);
    return [soft[y * size + x], soft[y * size + size - 1 - x], where];
  });
}

// ---------------------------------------------------------------------------------------------------- Eyes, ears
/** An eyeball that looks along +Z, with a cornea. Its coordinates lie flat over it, the pupil in the middle. */
export function createEye(rings = 48, around = 64) {
  const { radius } = EYE;
  return sheet(
    around,
    rings,
    (u, v) => {
      const polar = v * v * 0.35 * Math.PI + v * 0.35 * Math.PI,
        ring = Math.sin(polar) * radius,
        off = clamp(ring / (0.5 * radius)),
        lift = polar < 1 ? 0.0011 * (1 - off * off) ** 1.5 : 0;
      return [Math.sin(u * TAU) * ring, -Math.cos(u * TAU) * ring, Math.cos(polar) * radius + lift];
    },
    { uv: (_u, _v, p) => [0.5 + (0.5 * p[0]) / radius, 0.5 - (0.5 * p[1]) / radius] }
  );
}
/** The picture on the eyeball: white with fine veins, an iris of fibres and a pupil. */
export function createEyeMap(random, { iris = [0.2, 0.085, 0.03], size = 512 } = {}) {
  const grain = noise(random);
  return fill(size, (u, v) => {
    const x = (u - 0.5) * 4,
      y = (v - 0.5) * 4,
      far = Math.hypot(x, y),
      turn = Math.atan2(y, x) / TAU + 0.5;
    const vein = step(0.62, 0.72, grain(turn * 60 + far * 2, far * 9)) * step(1.05, 1.9, far) * 0.35;
    const white = [mix(0.82, 0.62, vein), mix(0.78, 0.25, vein), mix(0.75, 0.22, vein)];
    const fibre = grain(turn * 64 * 3, far * 5) * 0.6 + grain(turn * 64 * 7 + far * 3, far * 9) * 0.4,
      bright = (0.55 + 0.9 * fibre) * mix(1.7, 0.75, step(0.4, 0.95, far)) + 0.5 * bell(far - 0.47, 0.07);
    const pupil = step(0.36, 0.4, far + (fibre - 0.5) * 0.03);
    const inside = iris.map(c => c * bright * pupil + 0.002),
      share = step(1.03, 0.96, far);
    return white.map((c, i) => srgb(mix(c, inside[i], share)));
  });
}
/** The ear on the left (+X): a thin shell with a rolled rim. */
export function createEar(side = 1) {
  const body = sheet(
    72,
    48,
    (u, v) => {
      // A flat egg, seen from its face: `off` runs from the middle to the rim, then back on the other side.
      const turn = u * TAU,
        polar = clamp(v, 1e-3, 1 - 1e-3) * Math.PI,
        off = Math.sin(polar),
        front = Math.cos(polar);
      const wide = 0.0165 + 0.0035 * Math.sin(turn),
        y = Math.sin(turn) * off * 0.0295 - 0.001,
        z = Math.sign(Math.cos(turn)) * Math.abs(Math.cos(turn)) ** 0.78 * off * wide + 0.004 * Math.sin(turn) * off;
      const rim = bell(off - 0.9, 0.12) * step(-0.75, -0.2, Math.sin(turn) + 0.35 * -Math.cos(turn)),
        bowl = bell(Math.hypot(y + 0.004, z - 0.002), 0.0085),
        fold = bell(off - 0.62, 0.1) * step(-0.5, 0.3, Math.sin(turn));
      const relief = 0.0042 * rim - 0.0075 * bowl + 0.002 * fold;
      const x = front * 0.0019 * Math.sqrt(Math.max(1 - off ** 6, 0.02)) + relief * (0.9 + 0.1 * front);
      return [x, y, z];
    },
    { flip: true }
  );
  const lean = 0.42;
  for (const list of [body.positions, body.normals])
    for (let i = 0; i < list.length; i += 3) {
      const [x, y, z] = list.slice(i, i + 3);
      list[i] = side * (x * Math.cos(lean) - z * Math.sin(lean)) + (list === body.positions ? side * 0.0755 : 0);
      list[i + 1] = y + (list === body.positions ? -0.004 : 0);
      list[i + 2] = x * Math.sin(lean) + z * Math.cos(lean) + (list === body.positions ? -0.012 : 0);
    }
  if (side < 0)
    for (let i = 0; i < body.indices.length; i += 3) body.indices.splice(i, 2, body.indices[i + 1], body.indices[i]);
  return body;
}

// ---------------------------------------------------------------------------------------------------------- Hair
/** Strands of hair on a card: `map` with their cover, and `strandMap`, where red moves the highlight and green is shade. */
export function createHairMaps(random, { color = [0.045, 0.028, 0.02], width = 512, height = 1024 } = {}) {
  const cover = new Float32Array(width * height),
    tone = new Float32Array(width * height).fill(0.5),
    depth = new Float32Array(width * height);
  const columns = 4,
    wide = width / columns;
  for (let column = 0; column < columns; column++) {
    // The last column is a few loose hairs for the outer layer.
    const count = column === 3 ? 26 : 150;
    for (let strand = 0; strand < count; strand++) {
      const root = random(),
        lift = 0.12 + 0.76 * root,
        end = 0.68 + 0.32 * random() * (1 - Math.abs(root - 0.5)),
        thick = 0.7 + random() * 1.1,
        phase = random() * TAU,
        sway = (random() - 0.5) * 0.09,
        id = random(),
        near = random(),
        first = 0.15 * random() ** 1.3;
      for (let y = Math.floor(first * height); y < height * end; y++) {
        const t = y / height,
          x = (column + clamp(lift + sway * t + 0.012 * Math.sin(phase + t * 7), 0.04, 0.96)) * wide,
          size = thick * Math.sqrt(clamp((end - t) / 0.3)) * step(first - 0.002, first + 0.02, t);
        for (let k = Math.floor(x - 2); k <= x + 2; k++) {
          const at = y * width + k,
            a = clamp(size + 0.5 - Math.abs(k + 0.5 - x));
          if (a <= 0 || k < 0 || k >= width) continue;
          if (near >= depth[at] || a > cover[at]) {
            tone[at] = mix(tone[at], id, a);
            depth[at] = Math.max(near, depth[at]);
          }
          cover[at] = Math.max(cover[at], a);
        }
      }
    }
  }
  const map = { width, height, data: new Uint8Array(width * height * 4) },
    strandMap = { width, height, data: new Uint8Array(width * height * 4) };
  for (let i = 0; i < width * height; i++) {
    const shade = 0.75 + 0.5 * tone[i],
      fall = Math.floor(i / width) / height;
    for (let c = 0; c < 3; c++) map.data[i * 4 + c] = srgb(color[c] * shade * (1 + 0.5 * fall)) * 255;
    map.data[i * 4 + 3] = cover[i] * 255;
    strandMap.data[i * 4] = tone[i] * 255;
    strandMap.data[i * 4 + 1] = (0.45 + 0.55 * depth[i]) * 255;
    strandMap.data[i * 4 + 3] = 255;
  }
  return { map, strandMap };
}
/**
 * Long hair with a part in the middle and a knot on the crown, in `cards` cards from the skin outward. `back` is how far
 * the shoulders push it off.
 */
export function createHair(random, { cards = 900, segments = 16, back = 0.05 } = {}) {
  const out = { positions: [], normals: [], tangents: [], uvs: [], indices: [] };
  const scalp = (p, more) => egg(p[0], p[1], p[2], 0, 0.034, -0.012, 0.0755 + more, 0.0855 + more, 0.0955 + more);
  const away = p => {
    const e = 1e-3;
    return unit(
      [0, 1, 2].map(
        i =>
          scalp(
            p.map((v, k) => v + (k === i ? e : 0)),
            0
          ) -
          scalp(
            p.map((v, k) => v - (k === i ? e : 0)),
            0
          )
      )
    );
  };
  const card = (path, outward, wide, column, curl = 0.25) => {
    const first = out.positions.length / 3,
      last = path.length - 1;
    for (let i = 0; i <= last; i++) {
      const p = path[i],
        a = path[Math.max(i - 1, 0)],
        b = path[Math.min(i + 1, last)],
        along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]),
        side = unit(cross(along, outward[i])),
        n = unit(cross(side, along)),
        t = i / last,
        half = wide * 0.5 * (0.75 + 0.5 * Math.sin(Math.min(t * 1.4, 1) * Math.PI)) * (1 - 0.45 * t * t);
      for (let k = -1; k <= 1; k++) {
        const bow = k === 0 ? wide * curl * 0.5 : 0;
        out.positions.push(...p.map((v, c) => v + side[c] * half * k + n[c] * bow));
        out.normals.push(...unit(n.map((v, c) => v + side[c] * k * curl * 1.6)));
        // The way strands run bends smoothly over a card only with tangents; the light would show every triangle without.
        out.tangents.push(...side, 1);
        out.uvs.push((column + 0.5 + k * 0.46) / 4, t);
      }
    }
    for (let i = 0; i < last; i++)
      for (let k = 0; k < 2; k++) {
        const at = first + i * 3 + k;
        out.indices.push(at, at + 1, at + 3, at + 1, at + 4, at + 3);
      }
  };
  const knots = Math.floor(cards * 0.1),
    locks = Math.floor(cards * 0.03),
    tie = [0, 0.106, -0.066];
  const onto = (p, more) => {
    const n = away(p),
      d = scalp(p, more);
    return p.map((v, k) => v - n[k] * d);
  };
  // Hair falls straight once it has left the skull, close behind the neck and over the back.
  const fall = (p, thick, spread) => {
    const low = step(0.0, -0.09, p[1]);
    if (scalp(p, thick) < 0) p = onto(p, thick);
    return [p[0], p[1], Math.min(p[2], mix(p[2], -0.072 - thick - back * step(-0.12, -0.3, p[1]) - spread, low))];
  };
  for (let i = 0; i < cards - knots - locks; i++) {
    // The outer cards come first in the index, so that they hide the inner ones before those are shaded.
    const layer = 1 - i / (cards - knots - locks),
      front = random() < 0.58,
      loose = layer > 0.94,
      thick = 0.0012 + 0.0085 * layer + (loose ? 0.004 * random() : 0),
      wave = random() * TAU,
      path = [],
      outward = [];
    let p, way;
    if (front) {
      // From the hairline back to the tie. The first rows lie on the line itself, the rest behind it.
      const around = (random() - 0.5) * 2 * 1.75,
        x = Math.sin(around) * 0.076,
        z = Math.cos(around) * 0.09 - 0.012,
        behind = i % 3 === 0 ? 0 : 0.05 * random();
      p = onto([x, hairline(x, z) + 0.002 + 0.004 * random() + behind, z], 0.0004);
      if (random() < 0.06) p = onto([p[0], p[1] - 0.006, p[2]], 0.0004);
    } else {
      const around = Math.PI + (random() - 0.5) * 2 * 1.75,
        x = Math.sin(around) * 0.076,
        z = Math.cos(around) * 0.095 - 0.012;
      p = onto([x, mix(-0.045, 0.118, random()), z], 0.0006 + thick * 0.5);
    }
    const root = p,
      goal = unit(p.map((v, k) => tie[k] - v)),
      tail = [(random() - 0.5) * 0.034, 0, -0.012 * random()],
      gather = [p[0] * 0.2, tie[1] - 0.004 + 0.012 * random(), tie[2] - 0.014 - 0.004 * random()],
      long = 0.42 + 0.12 * random();
    way = goal;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      let at;
      if (front) {
        // Two thirds of the card lie over the skull, the last third is the start of the tail.
        const over = Math.min(t / 0.8, 1),
          ease = step(0, 1, over);
        at = root.map((v, k) => mix(v, gather[k], mix(over, ease, 0.4)));
        at[0] += Math.sin(over * Math.PI) * root[0] * 0.3;
        at = onto(
          at,
          thick * step(0, 0.75, over) + 0.0004 + 0.0012 * Math.sin(over * 9 + wave) * over * (loose ? 1.6 : 0.5)
        );
        if (t > 0.8) at = at.map((v, k) => v + [tail[0], -0.05, -0.004 + tail[2]][k] * ((t - 0.8) / 0.2));
      } else {
        const down = t * long;
        at = [
          root[0] * mix(1, 0.86, step(0, 0.3, down)) + 0.0035 * Math.sin(wave + down * 21) * step(0.03, 0.2, down),
          root[1] - down,
          root[2] + 0.003 * Math.cos(wave + down * 17)
        ];
        at = fall(at, thick, 0.02 * Math.abs(Math.sin(wave)) * step(0.1, 0.3, down));
      }
      path.push(at);
      const n = away(at),
        low = step(0.01, -0.07, at[1]);
      outward.push(unit(n.map((v, k) => mix(v, [at[0] * 7, 0.05, -0.8][k], low))));
    }
    // Along the hairline half the cards are of a few hairs, so that it does not end in the shapes of cards.
    const thin = loose || (front && i % 6 === 0);
    card(path, outward, thin ? 0.017 : 0.012 + 0.008 * random(), thin ? 3 : Math.floor(random() * 3), 0.18);
  }
  // A thin lock before each ear.
  for (let i = 0; i < locks; i++) {
    const side = i % 2 ? 1 : -1,
      wave = random() * 0.8,
      path = [],
      outward = [],
      root = onto([side * 0.07, 0.036 + 0.01 * random(), 0.03 - 0.012 * random()], 0.001),
      long = 0.2 + 0.09 * random();
    for (let s = 0; s <= segments; s++) {
      const down = (s / segments) * long,
        at = [
          root[0] + side * (0.006 * Math.sin(down * 16 + wave) + 0.004 * random() * step(0, 0.1, down)),
          root[1] - down,
          root[2] + 0.012 * step(0, 0.1, down) + 0.004 * Math.sin(down * 23 + wave)
        ];
      path.push(at);
      outward.push(unit([side, 0, 0.35]));
    }
    card(path, outward, 0.0075 + 0.004 * random(), i % 5 ? 3 : 0, 0.2);
  }
  // The knot: cards wound round a ball on the crown.
  for (let i = 0; i < knots; i++) {
    const tilt = (random() - 0.5) * 1.5,
      from = random() * TAU,
      far = 0.0235 + 0.004 * random(),
      path = [],
      outward = [];
    for (let s = 0; s <= segments; s++) {
      const turn = from + (s / segments) * 2.6,
        n = unit([
          Math.cos(turn),
          Math.sin(turn) * Math.sin(tilt) + 0.6 * Math.sin(tilt * 2 + turn * 0.3),
          Math.sin(turn) * Math.cos(tilt)
        ]);
      path.push([n[0] * far, 0.139 + n[1] * far * 0.85, -0.036 + n[2] * far]);
      outward.push(n);
    }
    card(path, outward, 0.016, Math.floor(random() * 3), 0.15);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------- Neck and robe
/** Half the robe's width and depth at a height. */
const robeSize = y => {
  const fall = clamp((-0.15 - y) / 0.47);
  return [
    mix(0.062, 0.2, step(0, 0.2, fall) ** 0.8) - 0.03 * step(0.45, 1, fall),
    mix(0.062, 0.115, step(0, 0.4, fall))
  ];
};
const robePlace = (u, v, lift = 0) => {
  // `u` goes round from the front, `v` down from the neck. In front the neckline falls to a point.
  const turn = u * TAU,
    front = Math.max(Math.cos(turn), 0) ** 3,
    y = mix(-0.15 - 0.012 * Math.cos(turn) - 0.115 * front, -0.62, v),
    fall = clamp((-0.15 - y) / 0.47),
    [wide, middle] = robeSize(y),
    deep = middle + 0.012 * bell(fall - 0.5, 0.2) * (Math.cos(turn) > 0 ? 1.6 : 0.4);
  const folds =
    0.0045 * Math.sin(turn * 7 + fall * 9) * step(0.12, 0.5, fall) +
    0.0028 * Math.sin(turn * 13 - fall * 9 + 1) * step(0.3, 0.8, fall) +
    0.0016 * Math.sin(fall * 30 + Math.sin(turn * 2) * 4) * step(0.2, 0.7, fall);
  const x = Math.sin(turn),
    z = Math.cos(turn);
  return [x * (wide + folds + lift), y, -0.02 + z * (deep + folds * 1.4 + lift)];
};
/** The neck, which widens into the chest just inside the robe. */
export const createNeck = () =>
  sheet(96, 72, (u, v) => {
    const turn = u * TAU,
      y = mix(-0.05, -0.35, v),
      low = step(-0.125, -0.215, y),
      front = Math.max(Math.cos(turn), 0) ** 3,
      [wide, deep] = robeSize(y),
      // The collar bones, and the hollow between them.
      bones =
        0.0035 *
        bell(y + 0.2 + 0.03 * Math.abs(Math.sin(turn)), 0.008) *
        Math.max(Math.cos(turn), 0) *
        step(0.05, 0.25, Math.abs(Math.sin(turn)));
    return [
      Math.sin(turn) * mix(0.049 + 0.004 * step(-0.09, -0.05, y), Math.max(wide - 0.024, 0.05), low),
      y,
      -0.013 + Math.cos(turn) * (mix(0.05, Math.max(deep - 0.016, 0.05) + 0.012 * front, low) + bones) - 0.007 * low
    ];
  });
export const createRobe = () => sheet(256, 128, (u, v) => robePlace(u, v), { uv: (u, v) => [u * 8, v * 4] });
/** The band along the neckline, laid over the robe, and a white one beneath it. */
export function createCollar(lift = 0.004, width = 0.09) {
  return sheet(
    200,
    14,
    (u, v) => {
      const p = robePlace(u, v * width, lift + 0.0035 * Math.sin(v * Math.PI) ** 0.5),
        n = unit([p[0], 0.25, p[2] + 0.02]);
      return p.map((value, k) => value + n[k] * 0.001);
    },
    { uv: (u, v) => [v * 0.5, u * 6] }
  );
}
/** A wide sleeve that hangs from a raised forearm. `at` is the wrist, `elbow` where the arm bends. */
export function createSleeve(at = [0.2, -0.14, 0.1], elbow = [0.275, -0.43, 0.04]) {
  const way = unit(at.map((v, k) => v - elbow[k])),
    out = unit(cross(way, [0, 0, 1])),
    front = cross(out, way);
  return sheet(
    128,
    72,
    (u, v) => {
      const turn = u * TAU,
        down = Math.max(Math.sin(turn - 0.3), 0),
        open = mix(0.052, 0.085, v) + 0.075 * down * v * v,
        fold = 0.006 * Math.sin(turn * 6 + v * 7) * v + 0.0035 * Math.sin(v * 30 + turn * 3) * step(0.1, 0.4, v);
      const a = Math.sin(turn) * (open + fold),
        b = Math.cos(turn) * (open * 0.8 + fold);
      return elbow.map((e, k) => mix(e, at[k] - way[k] * 0.045, v) + out[k] * a + front[k] * b);
    },
    { uv: (u, v) => [u * 4, v * 2.4], flip: true }
  );
}
/** The forearm and hand of the raised arm as signed distances of the engine, so that the fingers grow out of the palm. */
export function createHand(W, at = [0.2, -0.14, 0.1]) {
  const { sdfCapsule, sdfUnion, sdfEllipsoid, createSdfGeometry3D } = W;
  const parts = [
    sdfCapsule([0.04, -0.16, -0.035], [0, -0.01, 0], 0.024, { radiusEnd: 0.0195 }),
    sdfEllipsoid([0.034, 0.044, 0.0115], { at: [0, 0.034, 0] })
  ];
  const fingers = [
    [-0.026, 0.066, 0.052, 0.0072, -0.16],
    [-0.0095, 0.074, 0.066, 0.0078, -0.05],
    [0.0085, 0.073, 0.063, 0.0077, 0.05],
    [0.0255, 0.064, 0.05, 0.0068, 0.17]
  ];
  for (const [x, y, long, radius, lean] of fingers) {
    const knee = [x + Math.sin(lean) * long * 0.52, y + Math.cos(lean) * long * 0.52, 0.004],
      tip = [knee[0] + Math.sin(lean) * long * 0.5, knee[1] + long * 0.46, 0.015];
    parts.push(
      sdfCapsule([x, y - 0.012, 0], knee, radius * 1.08, { radiusEnd: radius }),
      sdfCapsule(knee, tip, radius, { radiusEnd: radius * 0.82 })
    );
  }
  parts.push(
    sdfCapsule([-0.022, 0.008, 0.006], [-0.047, 0.045, 0.016], 0.0125, { radiusEnd: 0.0095 }),
    sdfCapsule([-0.047, 0.045, 0.016], [-0.053, 0.073, 0.019], 0.0095, { radiusEnd: 0.0076 })
  );
  const geometry = createSdfGeometry3D(sdfUnion(parts, { smooth: 0.0045 }), {
    resolution: 112,
    triangles: 24000,
    occlusion: 0
  });
  return { geometry, at };
}
/**
 * The robe's weave: `map` with a pattern of clouds in rings, and `threadMap`, the way its threads run (red, green) and
 * how bright they are (blue). The pattern is woven across the ground, so light tells the two apart.
 */
export function createSilkMaps({ ground = [0.36, 0.03, 0.05], figure = [0.5, 0.07, 0.07], size = 512 } = {}) {
  const shape = (u, v) => {
    // Two rows of rings, the second set between the first, each with a scroll inside.
    let inside = 0;
    for (const [cx, cy] of [
      [0.25, 0.25],
      [0.75, 0.75]
    ]) {
      const x = ((u - cx + 1.5) % 1) - 0.5,
        y = ((v - cy + 1.5) % 1) - 0.5,
        far = Math.hypot(x, y),
        turn = Math.atan2(y, x);
      const ring = step(0.012, 0.007, Math.abs(far - 0.205)) + step(0.007, 0.003, Math.abs(far - 0.185));
      const scroll = Math.cos(turn * 4 - Math.log(far + 0.02) * 5.5),
        cloud = step(0.1, 0.35, scroll) * step(0.17, 0.155, far) * step(0.012, 0.03, far);
      const petal = step(0.02, 0, far - 0.27 - 0.03 * Math.cos(turn * 8)) * step(0.222, 0.228, far);
      inside = Math.max(inside, ring, cloud, petal * 0.9);
    }
    return clamp(inside);
  };
  const data = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) data[y * size + x] = shape((x + 0.5) / size, (y + 0.5) / size);
  return {
    map: fill(size, (_u, _v, x, y) => ground.map((c, i) => srgb(mix(c, figure[i], data[y * size + x])))),
    threadMap: fill(size, (_u, _v, x, y) => {
      const share = data[y * size + x],
        turn = share * (Math.PI / 2);
      return [0.5 + 0.5 * Math.cos(turn), 0.5 + 0.5 * Math.sin(turn), mix(0.62, 1, share)];
    })
  };
}

// --------------------------------------------------------------------------------------------------------- Bones
const JOINTS = 4;
/** Name, parent and place of each bone: chest, neck, head and arm, 24 strings of hair, and the rest in the face. */
function boneRows(count) {
  const rows = [
    ['chest', -1, [0, -0.42, 0]],
    ['neck', 0, [0, -0.16, -0.015]],
    ['head', 1, [0, -0.06, -0.01]],
    ['elbow', 0, [0.275, -0.43, 0.04]]
  ];
  for (let string = 0; string < 24; string++) {
    // The last two hang before the ears, the others behind the neck.
    const lock = string >= 22,
      side = string % 2 ? 1 : -1,
      x = lock ? side * 0.074 : ((string % 11) / 10 - 0.5) * 0.14,
      z = lock ? 0.036 : -0.08 - 0.03 * Math.floor(string / 11);
    for (let joint = 0; joint < JOINTS; joint++)
      rows.push([
        'hair' + string + '_' + joint,
        joint === 0 ? 2 : rows.length - 1,
        [x, lock ? 0.02 - joint * 0.07 : -0.04 - joint * 0.12, z]
      ]);
  }
  for (let i = 0; rows.length < count; i++) {
    // Over the front of the face, by the angle that never repeats.
    const up = 1 - (2 * (i + 0.5)) / (count - 100),
      around = Math.sin(i * 2.39996) * 1.4,
      ring = Math.sqrt(1 - up * up);
    rows.push([
      'face' + i,
      2,
      [Math.sin(around) * ring * 0.07, 0.01 + up * 0.09, 0.005 + Math.cos(around) * ring * 0.085]
    ]);
  }
  return rows;
}
/**
 * A skeleton for the bust. `weigh(arrays, part)` gives a part its `joints` and `weights`, four for each point; `part` is
 * 'head', 'hair', 'neck', 'chest' or 'arm'. `pose(object)` makes the bones of one person under `object`, with
 * `update(time, turn)` to move them.
 */
export function createRig(W, count = 256) {
  const rows = boneRows(count),
    named = start => rows.flatMap(([name], i) => (name.startsWith(start) ? [i] : [])),
    face = named('face'),
    hair = named('hair');
  const near = (bones, p, many, into) => {
    const list = bones
      .map(bone => [bone, rows[bone][2].reduce((sum, at, k) => sum + (at - p[k]) ** 2, 1e-5) ** -2.5])
      .sort((a, b) => b[1] - a[1])
      .slice(0, many);
    const all = list.reduce((sum, [, weight]) => sum + weight, 0);
    return list.map(([bone, weight]) => [bone, (weight / all) * into]);
  };
  const follow = {
    head: p => [[2, 0.5], ...near(face, p, 3, 0.5)],
    hair: p => {
      const loose = Math.abs(p[0]) > 0.058 && p[2] > 0 ? step(0.03, -0.03, p[1]) : step(0, -0.1, p[1]);
      return loose === 0 ? [[2, 1]] : [[2, 1 - loose], ...near(hair, p, 3, loose)];
    },
    neck: p => {
      const up = step(-0.17, -0.075, p[1]),
        low = step(-0.2, -0.13, p[1]);
      return [
        [2, up],
        [1, low * (1 - up)],
        [0, (1 - low) * (1 - up)]
      ];
    },
    chest: () => [[0, 1]],
    arm: () => [[3, 1]]
  };
  return {
    count: rows.length,
    weigh(positions, part) {
      const joints = new Uint16Array((positions.length / 3) * 4),
        weights = new Float32Array(joints.length);
      for (let i = 0; i < positions.length / 3; i++)
        follow[part]([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]).forEach(([bone, weight], k) => {
          joints[i * 4 + k] = bone;
          weights[i * 4 + k] = weight;
        });
      return { joints, weights };
    },
    pose(object) {
      const bones = rows.map(() => new W.Bone3D());
      rows.forEach(([name, parent, at], i) => {
        const origin = parent < 0 ? [0, 0, 0] : rows[parent][2];
        bones[i].name = name;
        bones[i].setPosition(at[0] - origin[0], at[1] - origin[1], at[2] - origin[2]);
        (parent < 0 ? object : bones[parent]).addChild(bones[i]);
      });
      object.updateWorldMatrices();
      const [chest, neck, head, elbow] = bones;
      return {
        head,
        /** The middle of the head seen from its bone. */
        middle: rows[2][2].map(value => -value),
        skeleton: new W.Skeleton3D(bones),
        update(time, turn) {
          const slow = Math.sin(time * 0.5) * turn,
            breath = Math.sin(time * 1.6);
          chest.setRotation(breath * 0.006 * turn, slow * 0.18, 0);
          neck.setRotation(0.01 * breath * turn, slow * 0.12, 0);
          head.setRotation(0.03 * Math.sin(time * 0.8) * turn, slow * 0.15, 0.03 * Math.sin(time * 0.37) * turn);
          elbow.setRotation(0, 0, 0.05 * Math.sin(time * 1.3) * turn);
          for (let i = 0; i < hair.length; i++) {
            const joint = i % JOINTS,
              swing = Math.sin(time * 1.9 - joint * 0.7 + i * 0.05) * 0.022 * turn;
            bones[hair[i]].setRotation(Math.min(swing, 0) * 0.6, 0, swing);
          }
        }
      };
    }
  };
}
