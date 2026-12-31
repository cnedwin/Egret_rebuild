// SPDX-License-Identifier: Apache-2.0
// Procedural atelier garment study. No external models or textures.
// Coordinates below are millimetres in the figure's bind plane, Y up, +Z forward.
const { sin, cos, PI, abs, min, max, exp, sqrt, floor, round } = Math;
const tau = 2 * PI,
  sat = (x) => max(0, min(1, x)),
  smooth = (x) => sat(x) ** 2 * (3 - 2 * sat(x));
const mix = (a, b, t) => a + (b - a) * t,
  bell = (x) => exp(-x * x);
const fabrics = [
  // shell, underrobe, outer edge, light, thread, stone, sash, inner pleats
  [0x37756a, 0xf3e8d0, 0x193c3e, 0xa7c7af, 0xe0c089, 0x82d2b9, 0x26534e, 0x7caaa0],
  [0x932b41, 0xf0c69e, 0x45182d, 0xcc705a, 0xeeb365, 0xdb6145, 0x532337, 0xbc4c49],
  [0x76919f, 0xe9e6d6, 0x243747, 0x445e71, 0xc8c8b7, 0x65b1a2, 0x35485b, 0x445d72],
  [0x323e4a, 0x8e3427, 0x1d1d24, 0x63554c, 0xc69456, 0xb95739, 0x722c27, 0x433432]
];
const linear = (c) => [16, 8, 0].map((n) => (((c >> n) & 255) / 255) ** 2.2);
// Cubic Hermite interpolation along evenly spaced stations.
function spline(rows, t) {
  const j = sat(t) * (rows.length - 1),
    i = min(rows.length - 2, floor(j)),
    f = j - i;
  const a = rows[max(i - 1, 0)],
    b = rows[i],
    c = rows[i + 1],
    d = rows[min(i + 2, rows.length - 1)];
  return b.map((v, k) => mix(v, c[k], smooth(f)) + 0.5 * f * (1 - f) * ((1 - f) * (c[k] - a[k]) + f * (c[k] - v)));
}
// Sewing reads only bind-pose inputs. A worker can use the exact same
// measurements and joint order without constructing a live skeleton.
export function sew(recipe, m, jointsIn, p, coat) {
  const id = recipe.id,
    scholar = id === 2,
    officer = id === 3,
    quiet = id === 0;
  const { shape } = recipe;
  const fitted = id < 2;
  // Waist suppression is shared by the upper panel, fastening and skirt.
  // Keep all controls in garment space. Do not move the armature or grips.
  const takeIn = fitted ? (quiet ? 13 : 14) * shape.waist : 0;

  const H = 1000 * m.height - 116,
    hip = m.hipY * 1000,
    width = m.shoulderWidth * 500;

  const palette = fabrics[id].map(linear);
  const slots = Object.fromEntries(jointsIn.map((b, i) => [b.name, i]));
  const y1 = hip + jointsIn[slots.spine1].position[1] * 1000,
    y2 = y1 + jointsIn[slots.spine2].position[1] * 1000;
  const axis = [
    [hip, slots.hips],
    [y1, slots.spine1],
    [y2, slots.spine2],
    [H - 340, slots.spine3]
  ];
  function trunk(y) {
    let k = 0;
    while (k < 2 && y > axis[k + 1][0]) k++;
    const [lo, i] = axis[k],
      [hi, j] = axis[k + 1];
    const w = sat((y - lo) / (hi - lo));
    return [i, j, 0, 0, 1 - w, w, 0, 0];
  }
  const gussets = [],
    cuffs = [],
    sleeves = [];
  const positions = [],
    colors = [],
    indices = [],
    joints = [],
    weights = [];
  function pt([x, y, z], c, light = 1, w = trunk(y)) {
    positions.push(x * 0.001, y * 0.001, z * 0.001);
    const [r, g, b] = palette[c];
    colors.push(r * light, g * light, b * light);
    joints.push(w[0], w[1], w[2], w[3]);
    weights.push(w[4], w[5], w[6], w[7]);
  }
  function grid(n, m, fn, loop = false, invert = false, skip) {
    const step = n + (loop ? 0 : 1),
      base = positions.length / 3;
    for (let j = 0; j <= m; j++)
      for (let i = 0; i < step; i++) {
        fn(i / n, j / m, i, j);
        if (!j || i === n || skip?.(i, j - 1)) continue;
        const k = base + (j - 1) * step + i,
          l = k + 1 - (i + 1 === step ? step : 0);
        if (!invert) indices.push(k, l, k + step, l, l + step, k + step);
        else indices.push(l, k, k + step, l, k + step, l + step);
      }
  }
  function bead(x, y, z, rx, ry, rz, c, w = trunk(y)) {
    grid(
      16,
      8,
      (u, v) => {
        const f = PI * (v - 0.5),
          r = cos(f);
        pt([x + rx * r * sin(tau * u), y + ry * sin(f), z + rz * r * cos(tau * u)], c, 0.78 + 0.26 * v, w);
      },
      true
    );
  }
  // Resolve the upper panel from the character's existing fitted surface, including
  // its exact neck opening, body proportions and shoulder height at both LODs.
  if (!p) throw Error('Missing tailored atelier body');
  let N = 1;
  while (N < p.length / 3 && abs(p[N * 3 + 1] - p[1]) < 0.1) N++;
  const M = p.length / (N * 3);
  if (!Number.isInteger(M) || M < 12) throw Error('Unknown atelier panel');
  // An overlapping panel spans the rib cage. Its tension lines fan out
  // from the fastening, then collect in short, softer tucks at the sash.
  // Use the very same displacement for the facing and the embroidery.
  function tucks(t, v) {
    const f = cos(t),
      s = sin(t),
      side = abs(s);
    const fall = v + 0.13 * s - 0.042 * s * s;
    const crease = (x, r) => bell(x / r) - 0.74 * bell((x - r * 1.28) / (r * 0.79));
    const bias =
      crease(fall - 0.53, 0.036) * bell((s - 0.46) / 0.51) +
      1.13 * crease(fall - 0.648 - 0.029 * s, 0.031) * bell((s - 0.17) / 0.78) +
      0.82 * crease(v - 0.74 + 0.056 * s, 0.023);
    const pinch = crease(side - 0.59 + (v - 0.5) * 0.48, 0.078) + 0.81 * crease(side - 0.8 + (v - 0.5) * 0.29, 0.072);
    const shoulder = crease(side - 0.73 + 0.71 * (v - 0.2), 0.071) * bell((v - 0.255) / 0.166);
    const back = crease(v - 0.63 + 0.097 * side, 0.032) + 0.62 * crease(v - 0.729 - 0.044 * s, 0.026);
    const pull = crease(v - 0.414 + 0.178 * side + 0.043 * s, 0.046) * bell((side - 0.738) / 0.235);
    const tuck = crease(v - 0.618 - 0.091 * s + 0.073 * s * s, 0.028) * bell((s + 0.595) / 0.334);
    const facing = 1 - 0.8 * bell((t + 0.46 + 0.34 * (v - 0.5)) / 0.28);
    return (
      (officer ? 0.92 : 0.86) *
      smooth(v * 9) *
      (1 - smooth((v - 0.76) / 0.11)) *
      facing *
      ((f > 0 ? 4.25 * bias : 3.7 * back) * smooth(abs(f) * 2) +
        3.65 * pinch * bell((v - 0.664) / 0.178) +
        3.3 * shoulder +
        2.9 * pull +
        2.3 * tuck)
    );
  }
  function at(t, v, h = 0) {
    const phi = (t + PI) / tau;
    const x = (phi - floor(phi)) * (N - 1),
      y = (1 - sat(v)) * (M - 1);
    const i = floor(x),
      j = min(floor(y), M - 2);
    const k = (j * N + i) * 3;
    function value(l) {
      const q = k + l;
      return mix(mix(p[q], p[q + 3], x - i), mix(p[q + 3 * N], p[q + 3 * N + 3], x - i), y - j);
    }
    const f = cos(t),
      s = sin(t);
    const slack = (scholar ? 9 : officer ? 4 : 5) * smooth(v * 7) * (1 - 0.78 * smooth((v - 0.68) / 0.19));
    const ridge = (0.87 * sin(13 * t + v * 4) + 0.39 * sin(t * 23 - v * 7)) * smooth(v * 11);
    const r = h + slack + ridge + tucks(t, v);
    const y1 = H + value(1),
      x1 = value(0) + s * r;
    const ease = bell((y1 - m.shoulderY * 1000 - 21) / 49) * s ** 4;
    const cap =
      (quiet || id === 1 ? 6 : 1) * ease -
      (officer ? 37 : scholar ? 21 : 7) * s * s * bell((y1 - m.shoulderY * 1000 + 12) / 62);
    const soft = bell((y1 - m.shoulderY * 1000 + 8) / 51);
    const down = m.shoulderY * 1000 - y1;
    const depth = -9 + f * ((officer ? 100 : scholar ? 94 : 89) + 28 * smooth((down + 43) / 155));
    const bridge = bell((down - 94) / 105) * smooth(v * 9) * max(0, f);
    const easeFront = scholar || officer ? 0 : min(1.46, max(0, (shape.chest - (quiet ? 1 : 1.04)) / 0.12));
    const z = mix(
      value(2),
      depth,
      officer || scholar ? 0.49 * soft + 0.27 * bridge : (0.61 - 0.26 * easeFront) * bridge
    );
    const tailor = (officer ? 13 : 7) * bell((down - 266) / 112) * smooth(v * 5);
    // Soften the pull from the facing into the darts, without scaling the waist,
    // arm holes or collar. The embroidery samples this same surface.
    const drape =
      easeFront *
      smooth((f - 0.09) / 0.6) *
      smooth((down - 33) / 68) *
      (1 - smooth((down - 190) / 84)) *
      (5 * bell((down - 143) / 71) * bell((abs(x1) - 66) / 52) - 2.5 * bell((down - 213) / 32));
    if (!fitted) return [x1 + (cap - tailor) * s, y1 - 9 * ease, z + f * r + drape];
    const waist = takeIn * smooth((down - 174) / 129) * smooth((v - 0.32) / 0.33);
    const shoulder = smooth(v * 8) * bell((down - 27) / 68);
    const front = smooth((f - 0.23) / 0.62) * smooth((down - 20) / 70);
    const bias = bell((abs(x1) - 62) / 61) * bell((down - 101) / 58);
    const support =
      front * (6.6 * bias - 3.3 * bell((down - 204) / 47) - 3.7 * bell(x1 / 45) * bell((down - 148) / 49));
    return [
      x1 + (cap - tailor - waist - 8 * shoulder) * s,
      y1 - 9 * ease - 6 * s * s * shoulder,
      z + f * (r - 0.53 * waist) + drape + support
    ];
  }
  // Main fabric, a small inward return at the neckline, and a lifted edge.
  grid(
    112,
    58,
    (u, v) => {
      const t = (u - 0.5) * tau;
      const light = 0.967 - 0.18 * bell((v - 0.814) / 0.068) + 0.021 * cos(18 * t + v * 6) + 0.031 * tucks(t, v);
      pt(at(t, v), 0, light);
    },
    true,
    true,
    (i, j) => j >= 5 && j < 25 && ((i >= 18 && i < 38) || (i >= 74 && i < 94))
  );
  grid(
    100,
    3,
    (u, v) => {
      const t = (u - 0.5) * tau,
        q = at(t, 0, -11 + v * 13);
      q[1] -= (1 - v) * 6;
      pt(q, 1, 0.68 + 0.23 * v);
    },
    true
  );
  const wb = H + p[1],
    beltTop = wb + [92, 76, 91, 99][id],
    beltBottom = wb - 29;
  // Collar is laid from the nape toward the sternum, continuing into a cross-body
  // closure on the wearer's right. The underlap vanishes beneath the leading edge.
  const facing = [
    [0, 0, 0.8, 1],
    [0.1, 1, 1, 1],
    [0.13, 2, 0.78, 2],
    [0.18, 3, 1, 2],
    [0.205, 4, 0.98, 4],
    [0.231, 4, 1.05, 4],
    [0.25, 3, 0.84, 3],
    [0.49, 4, 1, 3],
    [0.72, 3, 0.83, 3],
    [0.74, 4, 1, 4],
    [0.769, 4, 1, 4],
    [0.81, 3, 0.8, 2],
    [0.96, 2, 1, 2],
    [1, 0, 0.65, 2],
    [1, 0.1, 0.65, 0]
  ];
  const { positions: coords, uvs: uv, joints: ji, weights: we } = coat;
  let start = 1;
  const panel = (i) => uv[i * 2 + 1] >= uv[2 * i - 1];
  while (start < uv.length / 2 && panel(start)) start++;
  let end = start + 1,
    col = 1;
  while (end < uv.length / 2 && panel(end)) end++;
  while (uv[(start + col) * 2 + 1] === uv[start * 2 + 1]) col++;
  const count = (end - start) / col;
  if (!Number.isInteger(count) || count < 8) throw Error('Missing skirt panel');
  const neck = at(0, 0)[1],
    widthBand = scholar ? 58 : quiet ? 49 : officer ? 39 : 39;
  // Trace the overlap in a front plane and project back onto the curved rest
  // surface. Its projected line must not kink when chest depth or wrinkles vary.
  function drapePoint(angle, y, offset) {
    let t = sat((at(angle, 0)[1] - y) / (at(angle, 0)[1] - wb));
    const q = at(angle, t, offset);
    return at(angle, sat(t + (q[1] - y) / 475), offset);
  }
  function project(x, y, h) {
    const side = drapePoint(-PI / 2, y, 0);
    let angle = Math.asin(sat(x / side[0]));
    for (let i = 0; i < 2; i++) {
      const q = drapePoint(-angle, y, 0);
      angle += max(-0.17, min(0.17, (q[0] - x) / max(60, -side[0] * cos(angle))));
    }
    return [x, y, drapePoint(-angle, y, 0)[2] + h / max(0.6, cos(angle))];
  }
  function lapel(side, t, w, dh) {
    const cover = side > 0;
    const h = dh + 1.8 + 2.1 * sin(w * PI) + (cover ? 5.8 : 0) * smooth((t - 0.64) / 0.36);
    if (t <= 1) {
      const a = side * PI * (1 - t);
      const depth = at(a, 0)[1] - w * widthBand * (0.71 + 0.29 * smooth(t));
      const q = drapePoint(a, depth, h);
      q[1] += 1.5 * (1 - w);
      return q;
    }
    const f = t - 1,
      length = neck - beltTop + 35;
    const dy = f * length,
      depth = neck - dy - w * widthBand;
    const reach = (officer ? 0.67 : quiet ? 0.737 : 0.714) * lowW;
    const x =
      -reach * (1 - exp(-dy / (reach * 1.16))) * (0.68 + 0.32 * smooth(f / 0.81)) +
      w * widthBand * 0.74 * smooth(f / 0.32);
    // Follow the local top of the sloping sash before turning the facing
    // underneath it. A fixed cut-off would leave a gap on the low side.
    const a = Math.asin(max(-1, min(1, x / (lowW - 14))));
    const tuck = beltTop + 6 * sin(a) + 2 * sin(2 * a) - depth;
    const q = project(x, depth, h * (1 - smooth((tuck + 12) / 33)));
    q[2] -= 25 * smooth((tuck + 2) / 27);
    return q;
  }
  const lowW = max(abs(p[round(N * 0.25) * 3]), abs(coords[(start + round(col * 0.25)) * 3]) * 1000) + 7;
  const lowD = max(abs(p[round(N * 0.5) * 3 + 2]), abs(coords[start * 3 + 2]) * 1000) + 10;
  for (const s of [-1, 1]) {
    const end = s < 0 ? 1 : 2,
      steps = s < 0 ? 60 : 120;
    const points = facing.map(([w, h]) =>
      Array.from({ length: steps + 1 }, (_, i) => lapel(s, (end * i) / steps, w, h))
    );
    // Spread the stand-off over several stitches. Keep all edging rows in
    // register and let the stiffened facing bridge the soft diagonal folds.
    if (s === 1)
      for (const row of points) {
        const zs = row.map((p) => p[2]);
        for (let j = steps / 2 + 1; j < steps - 1; j++) {
          let z = 0;
          for (let n = -3; n <= 3; n++) z += (zs[min(steps, j + n)] * (4 - abs(n))) / 16;
          row[j][2] += max(-1.5, min(4, z - zs[j])) * smooth((j - 60) / 4);
        }
      }
    grid(
      steps,
      facing.length - 1,
      (u, v, i, j) => {
        const [, , l, c] = facing[j];
        pt(points[j][i], c, l);
      },
      false,
      s < 0
    );
  }
  // The embroideries are short sprays of tonal bamboo leaves and plum petals.
  // Coordinates stay on the cloth, so every stitch uses the same torso weights.
  if (quiet || id === 1) {
    const stem = (u, v = 0, h = 3.3) => {
      const a = 0.3 + 0.76 * u - 0.09 * sin(PI * u),
        length = 0.307 - 0.16 * u - 0.029 * sin(u * 4.5);
      return at(a + 2.5 * v, length + v, h);
    };
    grid(33, 1, (u, v) => pt(stem(u, (v - 0.5) * 0.0042), 4, 0.73));
    for (let k = 0; k < 6; k++) {
      const t = 0.02 + k * 0.139;
      const sign = k % 2 === 0 ? 1 : -1;
      grid(8, 2, (u, v) => {
        const side = (v - 0.5) * sin(PI * u);
        const q = stem(
          t + u * 0.17 + side * 0.073,
          sign * u * (k === 1 ? 0.062 : 0.043) - 0.004 * sin(PI * u) + 0.012 * side,
          4
        );
        pt(q, quiet ? 3 : 4, 0.83 - 0.32 * v);
      });
    }
    if (id === 1)
      for (const t of [0.1, 0.56, 0.9]) {
        const [x, y, z] = stem(t, 0.003, 5);
        for (let k = 0; k < 5; k++) {
          const a = (tau * k) / 5;
          bead(x + sin(a) * 5, y + cos(a) * 5, z - sin(a) * 2, 3, 3, 1.4, 4);
        }
        bead(x, y, z + 2, 2, 2, 1.7, 1);
      }
  }
  // Sample only the original pleated skirt. Refit its length, weight and border
  // independently of the sleeves. Reuse exact coat-strand skinning, including the slit.
  const length = [0.51, 0.29, 0.47, 0.07][id];
  const hemStart = positions.length / 3;
  const flex = new Float32Array(col * count * 3),
    lapShape = new Float32Array(col * count * 3);
  grid(
    col - 1,
    count - 1,
    (u, v, i, j) => {
      const k = start + j * col + i;
      const a = u * tau,
        s = sin(a),
        c = cos(a),
        near = min(u, 1 - u),
        f = 1 + (scholar ? 0.24 : 0.18) * v * v;
      // Pressed folds begin under the sash. A second, narrower set fans out
      // where the bias can open. End the relief before the reinforced slit.
      const edge = smooth(near / 0.062);
      const bias = a + 0.057 * sin(3 * a + 2 * v) + 0.024 * cos(7 * a - 3 * v) + 0.073 * sin(a) * sin(PI * v);
      // A bias cut pulls a few long pleats off centre. Smaller tucks die out
      // part way down the skirt instead of forming a continuous corrugation.
      const crease = cos(10 * bias + 0.88 * v + 0.69 * sin(5 * a - v));
      const ridge = cos(19 * bias - 1.3 * v + 0.78 * cos(3 * a + v));
      const breakAt = v + 0.088 * cos(a * 2 + 0.8) + 0.042 * sin(a * 5 + 0.3);
      const tuck = bell((breakAt - 0.419) / 0.061) - 0.62 * bell((breakAt - 0.482) / 0.043);
      const seam = 0.73 + 0.27 * cos(4 * a + 2.6 * v);
      const release = smooth(v / 0.32) * (0.28 + 0.72 * v);
      const ripple =
        edge *
        release *
        ((fitted ? 16 : 13) * seam * crease +
          (2.3 + 4 * bell((breakAt - 0.72) / 0.2)) * ridge -
          5 * crease ** 2 +
          4 +
          12 * tuck);
      const tension = sin(7 * bias + 3 * v);
      const fall = 2.2 + 4 * sin(9 * bias + 1.2) + 6 * crease + 2.7 * ridge;
      const y =
        coords[3 * k + 1] * 1000 -
        (coords[3 * (end - 1) + 1] * 1000 - 68) * (length / 0.515) * v * v +
        (0.5 + 0.5 * c) * v * v * (officer ? 105 : scholar ? 2 : quiet ? 8 : 53);
      const cross = (1 - smooth(min(u, 1 - u) * 7)) * (u < 0.5 ? -1 : 1);
      const x =
        coords[3 * k] * 1000 * f + s * ripple + cross * (scholar || quiet ? 1 : officer ? 0 : 0.42) * (-7 + 25 * v * v);
      const z =
        coords[3 * k + 2] * 1000 * (1 + 0.09 * v * v) +
        c * ripple +
        max(0, -cross) * 12 * smooth(v / 0.18) -
        15 * (1 - smooth(v / 0.116));
      const cidx =
        v > 0.836
          ? 0
          : j === count - 2 || i === 1 || i === col - 2
            ? 3
            : i === 0 || i === col - 1 || j === count - 1
              ? 2
              : near < 0.039 || v > 0.929
                ? 6
                : scholar && near > 0.135
                  ? 7
                  : 0;
      const w = [...ji.subarray(k * 4, k * 4 + 4), ...we.subarray(k * 4, k * 4 + 4)];
      // Extra sweep starts below the resting fingers. The skirt keeps
      // its original clearance over the hips and concealed trouser waist.
      const sweep =
        (fitted ? (quiet ? 16 : 13) : -3) * smooth((v - 0.64) / 0.36) - (fitted ? 16 : 9) * bell((v - 0.62) / 0.224);
      // Fan a short train behind the trailing heel under a running stride.
      const train = fitted ? smooth(-c * 1.28) * smooth((v - 0.31) / 0.68) : 0;
      const rear = quiet ? 198 : 177;
      // Reserve extra length in the troughs, away from the load-bearing knee.
      // The unrolled silk can only shorten when the pleats open. Preserve
      // the full cut length at the bottom of a fold, never exceed it.
      const drape =
        v ** 3 * mix(quiet ? 3.5 : 0, quiet ? max(11, 12 + fall) : max(3, 7 + fall), edge) +
        4 * edge * tension * sin(PI * v);
      const shade =
        1 + edge * release * (0.16 * seam * crease + 0.084 * ridge - 0.15 * max(0, -crease) ** 2 + 0.095 * tuck);
      const pleats = 0.091 * sin(11 * a + 0.51 * v);
      const tint = (0.74 + 0.18 * v + 0.027 * tension) * shade * (1 + edge * pleats * smooth(v / 0.46));
      pt([x + s * sweep, y + train * 44 * v + drape, z + c * 0.29 * sweep - rear * train], cidx, tint, w);
      // On the knees ease open the pressed side pleats. Keep the original
      // tailored knee envelope, independent of the formal standing silhouette.
      const natural = (4.5 * sin(18 * a + v * 3) + 3.2 * sin(30 * a - v * 5)) * v;
      const spread = fitted ? (quiet ? 36 : 21) * smooth((v - 0.54) / 0.46) : 0;
      const n = 3 * (j * col + i);
      flex[n] = 0.001 * (x + s * (spread + natural - ripple));
      flex[n + 1] = 0.001 * (y + train * 44 * v);
      flex[n + 2] = 0.001 * (z + c * (0.29 * spread + natural - ripple) - (quiet ? 222 : 187) * train);
      // Reserve a neutral base for the dyed, woven facing.
      // The lap is stretched across two knees. Roll the outer third back
      // towards the body, opening a fan of ridges below each hand. The sash
      // and both central edges stay pinned to the original seam.
      const foot = smooth((v - 0.62) / 0.36),
        apron = smooth((c + 0.25) / 0.98);
      // Cloth slack gathers under the outside of the bent knee. Folds
      // diverge from the two points of support and pool above the border.
      const fan =
        a * 10 + 0.72 * sin(3 * a) + 0.69 * v + 0.9 * sin(v * 5 - 2 * a) + 1.8 * sin(a) * bell((v - 0.485) / 0.25);
      const fluting = sin(fan) + 0.35 * sin(2 * fan + 0.51);
      const cut = edge * apron;
      const arc = (fitted ? 1 : 0.82) * cut;
      const radiate = (22 * fluting + 7) * smooth((v - 0.3) / 0.54);
      const turn = bell((v - 0.778 + 0.05 * sin(a * 6)) / 0.068);
      const dip = bell((v - 0.56) / 0.237) * smooth((c - 0.67) / 0.3);
      const biasPull = v - 0.55 + 0.104 * cos(4 * a - 0.4) + 0.058 * sin(3 * a + 0.6);
      const stack = bell(biasPull / 0.066) - 0.44 * bell((biasPull - 0.07) / 0.045);
      const loose = bell((v - 0.834 - 0.062 * cos(5 * a + 0.48)) / 0.057);
      const knee = bell((abs(s) - 0.72) / 0.24) * bell((v - 0.49) / 0.155);
      const cap = bell((abs(s) - 0.824) / 0.14) * bell((v - 0.694) / 0.109) * smooth(c / 0.35);
      const fanLift =
        ((18 * fluting + 12) * bell((v - 0.64) / 0.207) + 8 * turn + 25 * stack + 17 * loose - 6 * knee) * arc +
        11 * cap;
      const rise = smooth((v - 0.33) / 0.55);
      lapShape[n] = 0.001 * s * ((radiate - 9 * rise + 13 * loose) * arc + 13 * cap);
      lapShape[n + 1] = 0.001 * (fanLift - 4 * dip * edge + 4 * foot * arc);
      lapShape[n + 2] = 0.001 * (c * (arc * (radiate + turn * 14 + 13 * loose) + 13 * cap) - dip * edge);
      const border = smooth((v - 0.85) / 0.042);
      for (let ch = 0; ch < 3; ch++) colors[colors.length - 3 + ch] = mix(colors[colors.length - 3 + ch], tint, border);
    },
    false,
    true
  );
  // The two fronts still move independently. A pleated underpanel follows
  // both nearest coat chains. At the waist there are two shared trunk bones;
  // lower down each side contributes at most two joints. No per-frame readback.
  const panelStop = quiet || scholar ? count - 1 : round((count - 1) * (officer ? 0.53 : 0.71));
  grid(
    14,
    panelStop,
    (u, v, i, j) => {
      const a = start + j * col,
        b = a + col - 1,
        r = j / (count - 1);
      const from = 3 * (hemStart + j * col),
        to = from + 3 * (col - 1);
      const inner = (k) => 1000 * mix(positions[to + k], positions[from + k], u);
      const crease = sin(PI * u),
        x = inner(0),
        y = inner(1) + 10 * r * crease;
      const z = inner(2) - crease * (17 + 5 * cos(u * tau * 3));
      const w = new Map();
      for (const [key, blend] of [
        [a, smooth(u)],
        [b, 1 - smooth(u)]
      ]) {
        for (let k = key * 4; k < key * 4 + 4; k++) if (we[k] > 0) w.set(ji[k], (w.get(ji[k]) || 0) + blend * we[k]);
      }
      if (w.size > 4) throw Error('Unexpected skirt overlap weights');
      const bind = [0, 0, 0, 0, 0, 0, 0, 0];
      let t = 0;
      for (const [joint, weight] of w) {
        bind[t] = joint;
        bind[t + 4] = weight;
        t++;
      }
      pt([x, y, z], j === panelStop - 1 ? 3 : quiet ? 6 : officer ? 2 : 7, 0.66 + 0.11 * cos(u * tau * 4), bind);
    },
    false,
    true
  );
  // The waist turns into the belt over the existing waist-seam heights.
  function band(t, v, h = 0) {
    const s = sin(t),
      c = cos(t),
      angle = 6 * s + 2 * sin(t * 2);
    const bias = (officer ? 3 : 10) * sin(0.5 + 2 * t + 1.7 * v) * sin(v * PI);
    const r = h + 4 + 2 * sin(PI * v) - 7 * smooth((v - 0.53) / 0.47);
    const dart = takeIn * smooth((v - 0.21) / 0.58);
    return [
      (lowW + r - 11 * v - dart) * s,
      mix(beltBottom, beltTop, v) + angle + bias,
      (lowD + r - 6 * v - 0.53 * dart) * c
    ];
  }
  grid(
    104,
    22,
    (u, v, i, j) => {
      const t = u * tau;
      const edge = min(j, 22 - j);
      const h =
        edge === 0 ? (j === 0 ? -8 : -20) : edge === 1 ? 1 : edge < 4 ? 4 : (officer ? 1 : 1.8) * cos(2 * t + v * 17);
      pt(band(t, v, h), edge === 2 ? 4 : edge === 3 ? 2 : 6, 0.88 + 0.12 * cos(18 * v + 3 * t));
    },
    true
  );
  grid(
    104,
    6,
    (u, v, i, j) => {
      const t = u * tau;
      pt(band(t, 0.47 + 0.16 * sin(1.7 - t) + 0.16 * (v - 0.5), 6 + 2 * sin(v * PI)), j === 0 || j === 6 ? 2 : 3, 0.95);
    },
    true
  );
  if (officer) {
    // Hammered belt with separate laced plaques. Round over the plate edges and
    // keep the metal behind the belt pin, including when the pelvis is flexed.
    for (let k = 0; k < 14; k++) {
      const t = ((k + 0.5) * tau) / 14;
      grid(9, 7, (u, v, i, j) => {
        const r = sin(PI * u) * sin(PI * v);
        const a = t + 0.404 * (u - 0.5) * (0.92 + 0.08 * sin(PI * v));
        const [x, y, z] = band(a, 0.19 + 0.62 * v, 5 + 8 * sqrt(r));
        pt([x, y, z], min(i, 9 - i, j, 7 - j) === 0 ? 4 : 2, 0.48 + 0.41 * r);
      });
      const q = band(t, 0.5, 14);
      bead(...q, 3.7, 4, 4, 4);
    }
  }
  const angle = quiet ? 0.35 : id === 1 ? -0.31 : scholar ? 0.39 : 0;
  const [x, y, z] = band(angle, 0.5, officer ? 17 : 10);
  const w = trunk(y),
    sz = scholar ? 0.76 : officer ? 1.18 : 1;
  bead(x, y, z, 22 * sz, 18 * sz, 8, 4, w);
  bead(x, y, z + 3, 19 * sz, 15 * sz, 8, 2, w);
  bead(x, y, z + 7, 11 * sz, 13 * sz, 7, 5, w);
  if (!officer && id !== 1) {
    for (const sign of [-1, 1]) {
      const len = (sign === 1 ? 86 : 123) * (scholar ? 0.79 : 1);
      const path = (v) => [x + sign * (6 + 14 * sin(v * 2.75)) + 11 * v, y - len * v, z + 9 + v * 31];
      grid(
        8,
        16,
        (u, v) => {
          const [x, y, z] = path(v);
          pt([x + 2 * cos(u * tau), y, z + 2 * sin(u * tau)], 2);
        },
        true
      );
      const [a, b, c] = path(1);
      bead(a, b, c, 5, 7, 5, 4);
      bead(a, b - 14, c, 8, 14, 6, 5);
    }
  }
  // Graduated raglan sleeve. The inner fold flows over the armhole rather
  // than ending in a separate cuff at the shoulder. Broad cuffs hang to the rear.
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const upper = slots['upperArm' + side],
      fore = slots['foreArm' + side],
      clav = slots['clavicle' + side];
    const shoulder = m.shoulderY * 1000;
    const base = jointsIn[fore].position;
    const elbow = width + s * base[0] * 1000,
      eye = shoulder + 1000 * base[1];
    const tip = jointsIn[slots['hand' + side]].position;
    const wrist = elbow + s * tip[0] * 1000,
      low = eye + tip[1] * 1000;
    const factor = shape.build ** 0.42;
    const flare = [0.57, 0.12, 1.16, 0.02][id];
    const knots = [
      [width * 0.42, shoulder + 35, -15, 19, 39],
      [width * 0.66, shoulder + 25, -13, 40, 57],
      [width * 0.87, shoulder + 6, -11, 52, 65],
      [width + 7, shoulder - 34, -9, 53, 64],
      [mix(width, elbow, 0.37), mix(shoulder, eye, 0.37), -11, 53, 69],
      [mix(width, elbow, 0.74), mix(shoulder, eye, 0.74), -9, 49, 65],
      [elbow, eye, -10, 48, 61],
      [mix(elbow, wrist, 0.31), mix(eye, low, 0.31), -3, 51, 60],
      [mix(elbow, wrist, 0.59), mix(eye, low, 0.59), 6, 46, 55],
      [mix(elbow, wrist, 0.84), mix(eye, low, 0.84), 10, 43, 47],
      [wrist, low + 13, 14, 40, 44]
    ];
    function sleeve(a, t, h = 0) {
      const [x, y, z, rx, rz] = spline(knots, t);
      const k = smooth((t - 0.35) / 0.57) * flare,
        back = smooth((1 - cos(a)) * 0.5);
      const drag = back * k,
        front = 1 - back;
      const bend = t - 0.59 - 0.039 * cos(a - 1.17) - 0.024 * sin(2 * a + 0.45);
      const fluted = (2.6 * sin(5 * a + 4 * t + 0.84 * cos(a * 2)) + 1.4 * sin(9 * a - 2 * t)) * smooth(t * 5);
      const crimp =
        (0.52 + 0.52 * front) *
        (4.1 * bell((bend + 0.055) / 0.032) -
          3.5 * bell((bend + 0.017) / 0.024) +
          2.8 * bell((bend - 0.014) / 0.025) -
          3.1 * bell((bend - 0.05 - 0.019 * sin(a)) / 0.025) +
          3.6 * bell((bend - 0.082) / 0.03));
      const pull = t - 0.746 - 0.067 * sin(a + 0.36 * s) - 0.013 * cos(3 * a);
      const gather =
        (6.3 * bell(pull / 0.032) -
          3.8 * bell((pull - 0.038) / 0.028) +
          3.1 * bell((pull - 0.077 - 0.024 * sin(a)) / 0.028)) *
        (0.42 + 0.58 * front);
      const fold = k * (4.9 * sin(3 * a + 0.48 + 2.6 * (1 - t)) + 2.7 * sin(6 * a - 1.5 * t)) * (0.48 + 0.52 * back);
      const r =
        h +
        fluted +
        crimp +
        gather +
        fold -
        3 * bell((t - 0.476) / 0.224) -
        (fitted ? 9.5 * bell((t - 0.427) / 0.225) : 0);
      const rotate = 0.48 * (1 - smooth(t / 0.32)) + 0.18;
      const inward = smooth(-sin(a));
      const radius = (rx + r + 34 * k * (1 - 0.77 * inward) - (officer ? 8 * smooth((t - 0.6) / 0.28) : 0)) * factor;
      const dx = radius * sin(a) * cos(rotate),
        dy = radius * sin(a) * sin(rotate);
      const height = y + dy - (54 - 40 * inward) * drag + 9 * k + 5 * front * k + 8 * smooth((t - 0.82) / 0.18) * front;
      const depth = z + cos(a) * (rz * factor + r + 15 * k) - drag * (104 + 8 * sin(a * 2 - 0.55));
      // Give the inside of a bent elbow enough material to fold over the
      // joint without inverting a ring. Keep the outer point more defined.
      const span = 0.126 + 0.079 * front;
      const w0 = smooth((t - 0.09) / 0.26),
        w1 = smooth(0.5 + (t - 0.601) / (2 * span));
      const root = smooth((t - 0.015) / 0.19);
      const bind = [slots.spine3, clav, upper, fore, (1 - root) * (1 - w0), root * (1 - w0), w0 * (1 - w1), w0 * w1];
      return [[s * (x + dx), height, depth], bind];
    }
    const edge = officer ? 0.697 : id === 1 ? 0.831 : scholar ? 0.908 : 0.869;
    const rows = Array.from({ length: 38 }, (_, j) => [(edge * j) / 38, 0, 0]);
    for (const [t, h, c] of [
      [0, 0, 0],
      [0.02, 2, 2],
      [0.06, 3, 4],
      [0.1, 3, 4],
      [0.15, 2, 2],
      [0.31, 2, 6],
      [0.55, 2, 6],
      [0.77, 2, 6],
      [0.83, 2, 2],
      [0.87, 3, 4],
      [0.917, 3, 4],
      [0.94, 2, 2],
      [1, 2, 1],
      [1, -4, 1],
      [0.86, -5, 2],
      [0.76, -6, 2]
    ])
      rows.push([edge + (1 - edge) * t, h, c]);
    // Stitch a 40-column sleeve to the 80 vertices of a cut armhole. Reusing
    // actual torso indices, not duplicate bind-space positions, keeps the rim
    // watertight through forward rotation and IK. Follow the same rim winding
    // under reflection and reverse only the outgoing triangle winding.
    const count = 40,
      rim = [];
    function edgeIndex(i, j) {
      return j * 112 + (s > 0 ? 84 : 28) + s * i;
    }
    for (let k = 0; k < 80; k++) {
      if (k < 10) rim.push(edgeIndex(-10, 15 - k));
      else if (k < 30) rim.push(edgeIndex(k - 20, 5));
      else if (k < 50) rim.push(edgeIndex(10, k - 25));
      else if (k < 70) rim.push(edgeIndex(60 - k, 25));
      else rim.push(edgeIndex(-10, 95 - k));
    }
    const crown = Array.from({ length: count }, (_, i) => {
      const ang = (i * tau) / count,
        top = 0.5 + 0.5 * sin(ang),
        front = cos(ang);
      const root = rim[2 * i],
        p = positions.slice(root * 3, root * 3 + 3).map((v) => 1000 * v);
      const [q] = sleeve(ang, 0.442);
      const a = [p[0] + s * (8 + top * top * (fitted ? 41 : 61)), p[1] - 8 - (fitted ? 10 : 3) * top, p[2] + front * 6];
      const b = [
        q[0] - s * (top * (fitted ? 25 : 14) + 4),
        q[1] + 26 + top * top * (fitted ? 101 : 113),
        q[2] + front * 5
      ];
      return { p, a, b, q, top };
    });
    // Use the existing sample count for an inlaid shoulder band on the
    // officer. The bronze piping occupies a close pair of stations within
    // the same skinned surface, so it cannot float off the sleeve.
    const cuts = 14;
    const capStations = officer ? [1, 2, 3, 4.2, 5.4, 6.48, 6.69, 6.89, 7.91, 8.12, 8.39, 10.12, 12.03, 14] : null;
    const braid = [0, 0, 0, 0, 0, 2, 4, 3, 3, 2, 0, 0, 0, 0];
    for (let j = 0; j < 38; j++)
      rows[j][0] = j < cuts ? (0.442 * (j + 1)) / cuts : mix(0.442, edge, (j - cuts + 1) / (39 - cuts));
    const begin = positions.length / 3;
    sleeves.push({ begin, count });
    function tri(i, j, k) {
      if (s > 0) indices.push(i, k, j);
      else indices.push(i, j, k);
    }
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < count; i++) {
        const [t, h, c] = rows[j],
          angle = (tau * i) / count;
        let [q, w] = sleeve(angle, t, h);
        if (j < cuts - 1) {
          const { p, a, b, q: finish, top } = crown[i];
          const v = (capStations ? capStations[j] : j + 1) / cuts,
            u = 1 - v;
          q = p.map((x, k) => u * u * u * x + 3 * v * u * u * a[k] + 3 * u * v * v * b[k] + v * v * v * finish[k]);
          const blend = smooth(v * (1.14 - 0.19 * top));
          const anchor = trunk(p[1]);
          w = [
            anchor[0],
            anchor[1],
            clav,
            upper,
            anchor[4] * (1 - blend),
            anchor[5] * (1 - blend),
            blend * 0.28 * u,
            blend * (1 - 0.28 * u)
          ];
        }
        const trim = officer && j < cuts;
        const shade = trim && j <= 9 ? (j === 6 ? 0.87 : j < 6 ? 0.74 : 0.6) : 1;
        // Set the sleeve on the bias. Two soft tucks run from the inside of
        // the elbow and dissipate at the stiffer shoulder seam.
        const tension = t - 0.414 + 0.075 * cos(angle - 0.87) + 0.021 * sin(2 * angle);
        const plait =
          (bell(tension / 0.045) - 0.58 * bell((tension + 0.061) / 0.034)) *
          smooth((t - 0.16) / 0.155) *
          (1 - smooth((t - 0.46) / 0.102));
        const dent = (officer ? 2.4 : 4.6) * plait;
        q[0] += s * dent * sin(angle);
        q[2] += dent * cos(angle);
        const bias = t - 0.74 - 0.066 * sin(angle + 0.36 * s);
        const inside = t - 0.602 - 0.053 * cos(angle - 1.12) - 0.02 * sin(2 * angle + 0.45);
        const crease =
          0.097 * bell(bias / 0.03) -
          0.16 * bell((bias - 0.04) / 0.03) +
          0.052 * sin(5 * angle + 4 * t) +
          0.11 * bell((inside + 0.059) / 0.04) -
          0.21 * bell((inside + 0.02) / 0.027) +
          0.052 * bell((inside - 0.016) / 0.033);
        pt(
          q,
          officer && t > 0.73 ? 2 : trim ? braid[j] : c,
          shade * (0.95 + 0.09 * sin(angle) * smooth(t * 4) + crease * smooth((t - 0.33) / 0.26) + 0.14 * plait),
          w
        );
        // The inside and outside halves mirror the same woven band. Both
        // endpoints fall on a seam, without an extra strip or a draw call.
        if ((quiet || scholar) && j >= 39 && j <= 50) {
          const ink = 0.94 + 0.11 * sin(angle);
          for (let channel = 1; channel <= 3; channel++) colors[colors.length - channel] = ink;
          cuffs.push([
            begin + count * j + i,
            2 * (1 - abs((2 * i) / count - 1)),
            0.305 - (0.28 * (t - edge)) / (1 - edge)
          ]);
        }
        // A sleeve's inner surface rolls outwards when reaching above the head.
        const under = smooth((-sin(angle) + 0.21) / 0.99) * smooth((t - 0.0) / 0.11) * smooth((0.54 - t) / 0.27);
        if (under > 0) gussets.push([begin + count * j + i, s, under]);
        const from = begin + count * j + i,
          to = begin + count * j + ((i + 1) % count);
        if (j) {
          tri(from - count, to - count, from);
          tri(to - count, to, from);
        } else {
          const q0 = rim[2 * i],
            q1 = rim[2 * i + 1],
            q2 = rim[(2 * i + 2) % 80];
          tri(q0, q1, from);
          tri(q1, to, from);
          tri(q1, q2, to);
        }
      }
    // Fair the shoulder-to-sleeve transition along the cloth grain, retaining
    // the shaped elbow, the braided band, the sewn shoulder and the cuff.
    for (let i = 0; i < 3 * count; i++) {
      for (let pass = 0; pass < 2; pass++) {
        const start = 3 * (begin + (cuts - 1) * count) + i,
          stride = 3 * count;
        let previous = positions[start - 4 * stride];
        for (let row = -3; row <= 3; row++) {
          const k = start + row * stride,
            current = positions[k];
          if (!officer || row >= -1)
            positions[k] = mix(current, 0.5 * (previous + positions[k + stride]), 0.61 - 0.115 * abs(row));
          previous = current;
        }
      }
    }
    // Fair the cap on both sides of the seam. Preserve the neckline and arm
    // weights. Each relaxation pass reads a frozen neighbourhood, so neither
    // the sewing direction nor the handedness influences the result.
    const nodes = new Map();
    function neighbour(i, j) {
      let group = nodes.get(i);
      if (!group) nodes.set(i, (group = new Set()));
      group.add(j);
    }
    for (let k = 0; k < indices.length; k += 3) {
      const i = indices[k],
        j = indices[k + 1],
        l = indices[k + 2];
      if (i < 112 * 59) {
        const column = i % 112,
          row = floor(i / 112);
        if (abs(column - (s > 0 ? 84 : 28)) > 17 || abs(row - 15) > 16) continue;
      } else if (i < begin || i >= begin + count * 6) continue;
      neighbour(i, j);
      neighbour(i, l);
      neighbour(j, i);
      neighbour(j, l);
      neighbour(l, i);
      neighbour(l, j);
    }
    const blend = new Map(rim.map((i) => [i, 1]));
    for (let pass = 0; pass < 4; pass++) {
      for (const i of [...blend.keys()])
        for (const q of nodes.get(i) || []) if (!blend.has(q)) blend.set(q, [0.89, 0.69, 0.4, 0.12][pass]);
    }
    const scratch = new Float32Array(blend.size * 3);
    for (let step = 0; step < 10; step++) {
      let h = 0;
      for (const [i, r] of blend) {
        const near = nodes.get(i);
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          for (const q of near) sum += positions[q * 3 + k];
          scratch[h++] = mix(positions[i * 3 + k], sum / near.size, 0.64 * r);
        }
      }
      h = 0;
      for (const i of blend.keys()) for (let k = 0; k < 3; k++) positions[i * 3 + k] = scratch[h++];
    }
    // Lined cuffs return toward the wrist, with wrist-sized inners under the bell.
    if (!officer) {
      const returnRows = [
        [0.954, -5, 6],
        [0.924, -6, 2],
        [0.883, -8, 2],
        [0.835, -9, 2],
        [0.774, -8, 2],
        [0.761, -6, 2]
      ];
      grid(
        40,
        returnRows.length - 1,
        (u, v, i, j) => {
          const [t, h, c] = returnRows[j],
            ang = u * tau;
          const [q, w] = sleeve(ang, t, h);
          const f = smooth((j - 1) / 4);
          q[0] = mix(q[0], s * (wrist - 4 + 34 * sin(ang)), f);
          q[1] = mix(q[1], low + 25 + 4 * sin(ang), f);
          q[2] = mix(q[2], 13 + 34 * cos(ang), f);
          pt(q, c, 0.51 + 0.09 * v, w);
        },
        true,
        s < 0
      );
    }
    // A close under-sleeve inside the bell hides the end of the wrist at
    // sharp elbow bends without changing finger weights or either grip.
    grid(
      24,
      5,
      (u, v, i, j) => {
        const t = tau * u,
          rad = 31 + 6 * (1 - v) + (j === 5 ? -8 : 0);
        const [q, w] = sleeve(t, 0.81 + 0.19 * v, -3);
        pt(
          [
            s * (mix(wrist - 10, wrist, v) + rad * sin(t)),
            low + mix(83, 1, v) + 3 * sin(t),
            mix(7, 14, v) + (rad + 2) * cos(t)
          ],
          j === 4 ? 1 : 2,
          0.63,
          w
        );
      },
      true,
      s > 0
    );
    if (scholar || quiet) {
      // Narrow piping follows the oblique cuff and remains parallel in motion.
      grid(
        44,
        4,
        (u, v, i, j) => {
          const [q, w] = sleeve(tau * u, 0.916 + 0.012 * v, 3.5);
          pt(q, j === 1 || j === 2 ? 3 : 6, scholar ? 0.92 : 1.14, w);
        },
        true,
        s > 0
      );
    }
    if (officer || id === 1) {
      const start = officer ? 0.706 : 0.815;
      const seg = [
        [0, 0, 2],
        [0.012, 5, 2],
        [0.026, 6, 4],
        [0.044, 6, 4],
        [0.059, 5, 2],
        [0.068, 4, 2],
        [0.12, 4, 6],
        [0.151, 4, 2],
        [0.23, 4, 2],
        [0.5, 4, 2],
        [0.73, 5, 2],
        [0.761, 5, 6],
        [0.79, 5, 6],
        [0.84, 5, 2],
        [0.87, 5, 4],
        [0.893, 5, 4],
        [0.92, 4, 2],
        [0.947, 4, 2],
        [0.95, -3, 2]
      ];
      grid(
        44,
        seg.length - 1,
        (u, v, i, j) => {
          const [p, r, c] = seg[j],
            ang = u * tau,
            t = mix(start, 0.994, p + 0.036 * cos(ang) * sin(p * PI));
          const [q, w] = sleeve(ang, t, r);
          pt(q, c, cos(ang * 5) * 0.072 + 0.9, w);
        },
        true,
        s > 0
      );
      if (officer)
        for (let k = 0; k < 5; k++) {
          const f = k * 0.22 + 0.05;
          grid(
            4,
            7,
            (u, v) => {
              const [q, w] = sleeve(f - 0.16 + (u - 0.5) * 0.18, 0.763 + v * 0.149, 6.1 + 1.5 * sin(PI * u));
              pt(q, u === 0 || u === 1 ? 6 : 2, 1, w);
            },
            false,
            s > 0
          );
          const [q, w] = sleeve(f - 0.16, 0.785, 8);
          bead(...q, 2.3, 3, 2.3, 4, w);
        }
    }
  }
  return {
    flex,
    lapShape,
    gussets,
    cuffs,
    sleeves,
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
    joints: new Uint16Array(joints),
    weights: new Float32Array(weights),
    hemStart,
    count,
    col
  };
}

import { floorDrape } from './drape.mjs';
import { lapOffsets } from './seat.mjs';
// Build off-scene for the same assembly transaction as the silk coat.
export function dressStudy(W, actor, tile, panels, prepared) {
  const {
    skeleton,
    measurements,
    meshes: { coat: plain }
  } = actor.figure;
  const attr = (name) => plain.geometry.getAttribute(name).data;
  // Only the portrait's collar panels are eligible. Never infer ownership
  // from a bone count or a label shared by an accessory the game attached.
  const torso = panels.find((n) => {
    const bounds = n.geometry.boundingBox;
    return bounds[1] < -450 && bounds[2] < -100;
  });
  if (!torso) throw Error('Missing tailored atelier body');

  const made =
    prepared ??
    sew(actor.recipe, measurements, skeleton.bones, torso.geometry.getAttribute('position').data, {
      positions: attr('position'),
      uvs: attr('uv'),
      joints: attr('joints'),
      weights: attr('weights')
    });
  // Knee folds and seated normals are per outfit. Keep the transferred rest pose reusable.
  const sheet = prepared
    ? {
        ...made,
        plain,
        positions: made.positions.slice(),
        colors: made.colors.slice(),
        lapShape: made.lapShape.slice()
      }
    : { ...made, plain };
  const gather = floorDrape(W, actor, sheet);
  let g,
    cloth,
    node,
    map,
    disposed = false;
  try {
    g = W.createGeometry3D({ positions: sheet.positions, colors: sheet.colors, indices: sheet.indices });
    const normal = g.getAttribute('normal')?.data;
    if (normal)
      for (const [i, s, w] of sheet.gussets) {
        const k = 3 * i,
          f = w * 0.96;
        const x = mix(normal[k], s * 0.88, f),
          y = mix(normal[k + 1], -0.38, f),
          z = normal[k + 2] * (1 - f * 0.66);
        const norm = Math.hypot(x, y, z) || 1;
        normal[k] = x / norm;
        normal[k + 1] = y / norm;
        normal[k + 2] = z / norm;
      }
    g.setAttribute('joints', new W.Attribute3D(new Uint16Array(sheet.joints), 4));
    g.setAttribute('weights', new W.Attribute3D(new Float32Array(sheet.weights), 4));
    // Bind-space coordinates keep the painted pattern on the garment during motion.
    const st = new Float32Array((sheet.positions.length / 3) * 2);
    for (let i = 0, j = 0; i < sheet.positions.length; i += 3) {
      const x = sheet.positions[i],
        y = sheet.positions[i + 1],
        z = sheet.positions[i + 2];
      st[j++] = (x + 0.49 * z + 0.004 * Math.sin(y * 34)) / 0.159;
      st[j++] = 0.34 + 0.62 * sat((y - 0.13 * z) / 2.05);
    }
    // Align warp and weft with the pattern pieces. The old planar mapping
    // stretched threads on the sides of the ribcage and upper arms.
    for (let j = 0; j <= 58; j++)
      for (let i = 0; i < 112; i++) {
        const k = (112 * j + i) * 2;
        st[k] = 3.4 * (1 - abs(i / 56 - 1));
        st[k + 1] = 0.96 - (0.59 * j) / 58;
      }
    for (const { begin, count } of sheet.sleeves)
      for (let j = 0; j <= 38; j++)
        for (let i = 0; i < count; i++) {
          const k = (begin + j * count + i) * 2;
          st[k] = 1.35 * (1 - abs((2 * i) / count - 1));
          st[k + 1] = 0.94 - (0.55 * j) / 38;
        }
    // The border wraps in cloth coordinates, so its pitch is independent
    // of foreshortening. The first third of the tile holds one repeat.
    for (let j = 0; j < sheet.count; j++)
      for (let i = 0; i < sheet.col; i++) {
        const k = (sheet.hemStart + j * sheet.col + i) * 2,
          v = j / (sheet.count - 1);
        st[k] = (i / (sheet.col - 1)) * 12;
        st[k + 1] = v > 0.84 ? 0.34 - 1.9375 * (v - 0.84) : 0.34 + 0.6 * (1 - v / 0.84);
      }
    for (const [i, u, v] of sheet.cuffs) {
      st[2 * i] = u;
      st[2 * i + 1] = v;
    }
    g.setAttribute('uv', new W.Attribute3D(st, 2));
    if (tile) map = new W.Texture3D(tile, { colorSpace: 'linear', wrapS: 'repeat', wrapT: 'repeat', anisotropy: 4 });
    cloth = W.createSilkMaterial3D({
      map,
      side: 'double',
      vertexColors: true,
      roughness: 0.855,
      sheen: 0.12,
      luster: 0.068
    });
    node = new W.Mesh3D(g, cloth);
    node.name = 'atelier-robe';
    node.castShadow = node.receiveShadow = true;
    node.pickable = false;
    node.bind(actor.figure.skeleton, sheet.plain.bindMatrix);
  } catch (error) {
    node?.removeFromParent();
    try {
      g?.dispose();
    } finally {
      try {
        cloth?.dispose();
      } finally {
        map?.dispose();
      }
    }
    throw error;
  }
  // The seated rig translates the folds without spinning their chains.
  // Follow that change of slope on the lap, easing back to the original
  // shading at the ankle and when standing. No steady-state buffer writes.
  const normalStream = g.getAttribute('normal'),
    positionStream = g.getAttribute('position'),
    colorStream = g.getAttribute('color');
  const { hemStart, col, count } = sheet;
  const offset = hemStart * 3,
    open = positionStream.data.slice(offset, offset + sheet.flex.length);
  let seat = 0,
    lastSeat = 0,
    rest,
    lap,
    dye,
    shadow,
    amount = 0,
    from = 0,
    goal = null,
    fold = 0,
    priorFold = 0;
  function easeKnee(kind) {
    const low = kind === 'crawl' || kind === 'climb';
    const w = actor.actions.blend;
    const f = mix(priorFold, low ? 1 : 0, smooth(low ? w / 0.125 : (w - 0.87) / 0.13));
    const on = kind === 'meditate';
    const seated = mix(lastSeat, on ? 1 : 0, smooth(on ? (w - 0.68) / 0.32 : w / 0.31));
    if (f === fold && seated === seat) return;
    seat = seated;
    const data = positionStream.data;
    for (let k = 0; k < open.length; k++)
      sheet.positions[offset + k] = data[offset + k] = mix(open[k], sheet.flex[k], f) + seated * sheet.lapShape[k];
    positionStream.touch();
    fold = f;
  }
  function lapLight() {
    const seated = actor.actions.name === 'meditate';
    if (goal !== actor.actions.name) {
      from = amount;
      lastSeat = seat;
      priorFold = fold;
      goal = actor.actions.name;
    }
    const next = mix(from, seated ? 1 : 0, actor.actions.blend);
    if (next === amount) {
      easeKnee(goal);
      return;
    }
    const data = normalStream.data,
      at = hemStart * 3;
    if (!rest) {
      rest = data.slice(at, at + col * count * 3);
      lap = rest.slice();
      dye = colorStream.data.slice(at, at + col * count * 3);
      shadow = dye.slice();
      // Evaluate the final folded shape once, in pelvis space. The lap
      // translation has a very different slope from the hanging skirt;
      // rotating rest normals alone cannot capture that change.
      const shifts = lapOffsets(actor.figure, actor.recipe.id);
      const bones = actor.figure.bones;
      const leg = (-bones.shinR.position[1] - bones.footR.position[1]) / 0.84;
      const base = actor.figure.measurements.hipY - 0.159 * leg;
      const posed = new Float32Array(open.length);
      for (let k = 0; k < open.length; k += 3) {
        let x = open[k] + sheet.lapShape[k],
          y = open[k + 1] + sheet.lapShape[k + 1],
          z = open[k + 2] + sheet.lapShape[k + 2];
        for (let n = 4 * (hemStart + k / 3), end = n + 4; n < end; n++) {
          const w = sheet.weights[n],
            m = 3 * sheet.joints[n];
          x += w * shifts[m];
          y += w * shifts[m + 1];
          z += w * shifts[m + 2];
        }
        // A soft contact patch below each resting palm. Match the wrist
        // target in the seated pose; roll off before the outside knee.
        const reach = z - 0.208 * leg;
        const press =
          smooth((abs(x) - 0.09) / 0.076) *
          smooth((0.39 - abs(x)) / 0.076) *
          smooth((reach + 0.095) / 0.103) *
          smooth((0.25 - reach) / 0.087);
        const limit = base + 0.237 + 0.023 * (leg - 1) + 0.039 * bell((reach + 0.018) / 0.048);
        const delta = y - limit;
        // The cloth has a little spare length under the finger pads.
        // Let part of it bridge a hollow instead of hanging free.
        const bridge = 0.87 * bell((reach - 0.113) / 0.042) * bell((abs(x) - 0.23) / 0.06);
        const dent = press * mix(0.5 * (delta + sqrt(delta * delta + 0.00004)), max(-0.012, delta), bridge);
        sheet.lapShape[k + 1] -= dent;
        posed[k] = x;
        posed[k + 1] = y - dent;
        posed[k + 2] = z;
      }
      for (let j = 0; j < count; j++)
        for (let i = 0; i < col; i++) {
          const t = j / (count - 1),
            k = (j * col + i) * 3;
          const left = i ? k - 3 : k,
            right = i + 1 < col ? k + 3 : k;
          const up = j ? k - 3 * col : k,
            down = j + 1 < count ? k + 3 * col : k;
          const ax = posed[down] - posed[up],
            ay = posed[down + 1] - posed[up + 1],
            az = posed[down + 2] - posed[up + 2];
          const bx = posed[right] - posed[left],
            by = posed[right + 1] - posed[left + 1],
            bz = posed[right + 2] - posed[left + 2];
          const nx = ay * bz - az * by,
            ny = az * bx - ax * bz,
            nz = ax * by - ay * bx;
          const w = 0.92 * smooth((t - 0.16) / 0.14);
          const gain = w / (sqrt(nx * nx + ny * ny + nz * nz) || 1);
          const x = rest[k] * (1 - w) + nx * gain;
          const y = rest[k + 1] * (1 - w) + ny * gain;
          const z = rest[k + 2] * (1 - w) + nz * gain;
          const l = Math.hypot(x, y, z) || 1;
          lap[k] = x / l;
          lap[k + 1] = y / l;
          lap[k + 2] = z / l;
          if (i > 1 && i < col - 2 && j > 1 && j < count - 2) {
            // Inward curvature gathers ambient shadow. Use actual lengths
            // on both axes so stretched triangles don't darken the flanks.
            let curl = 0;
            for (const stride of [6, 6 * col]) {
              const dx = posed[k + stride] + posed[k - stride] - 2 * posed[k];
              const dy = posed[k + 1 + stride] + posed[k + 1 - stride] - 2 * posed[k + 1];
              const dz = posed[k + 2 + stride] + posed[k + 2 - stride] - 2 * posed[k + 2];
              curl += (dx * x + dy * y + dz * z) / l;
            }
            const tint = 1 - 0.39 * sat(curl / 0.026) + 0.14 * sat(-curl / 0.022);
            for (let c = k; c < k + 3; c++) shadow[c] *= tint;
          }
        }
    }
    easeKnee(goal);
    if (next === 0 || next === 1) {
      data.set(next ? lap : rest, at);
      colorStream.data.set(next ? shadow : dye, at);
    } else
      for (let j = 0; j < rest.length; j++) {
        data[at + j] = mix(rest[j], lap[j], next);
        colorStream.data[at + j] = mix(dye[j], shadow[j], next);
      }
    normalStream.touch();
    colorStream.touch();
    amount = next;
  }
  return {
    node,
    gather() {
      if (!disposed && node.visible) {
        lapLight();
        gather();
      }
    },
    release() {
      if (disposed) return;
      disposed = true;
      try {
        g.dispose();
      } finally {
        try {
          cloth.dispose();
        } finally {
          map?.dispose();
        }
      }
    }
  };
}
