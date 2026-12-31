// SPDX-License-Identifier: Apache-2.0
import { fitMandible } from './jaw.mjs';
// Four individually authored adult portraits. Distances are in mm, measured from eye height.
const { abs, min, max, cos, sin, sqrt, pow, PI, exp, sign } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = t => max(0, min(1, t));
const ss = t => clamp(t) ** 2 * (3 - 2 * clamp(t));
const B = (x, w) => exp(-((x * x) / (w * w)));
export const names = ['清蘅', '绛雪', '砚秋', '朔川'];
export const profiles = [
  {
    id: 0,
    w: 72,
    h: 116,
    chin: 94,
    skin: 0xeebda6,
    eye: 32.07,
    span: 15.73,
    high: 5.78,
    low: 4.02,
    slant: 1.99,
    bridge: 0.76,
    nose: 14.08,
    lip: 22.19,
    lipY: -56.5,
    full: 1.05,
    brow: 0.89,
    iris: 7.25,
    cheek: 3.17,
    jaw: 0.933,
    earY: -7
  },
  {
    id: 1,
    w: 73,
    h: 114,
    chin: 102,
    skin: 0xe8ae95,
    eye: 31.4,
    span: 16.29,
    high: 5.3,
    low: 4.06,
    slant: 2.18,
    bridge: 0.98,
    nose: 16.4,
    lip: 23.25,
    lipY: -55.5,
    full: 1.04,
    brow: 1.24,
    iris: 6.89,
    cheek: 3,
    jaw: 0.952,
    earY: -8
  },
  {
    id: 2,
    w: 74.9,
    h: 123,
    chin: 105,
    skin: 0xdba58a,
    eye: 31.52,
    span: 15.88,
    high: 4.95,
    low: 3.82,
    slant: 0.83,
    bridge: 1.09,
    nose: 16.2,
    lip: 24.3,
    lipY: -59,
    full: 0.88,
    brow: 1.29,
    iris: 6.47,
    cheek: 1.95,
    jaw: 1.047,
    earY: -8
  },
  {
    id: 3,
    w: 75.3,
    h: 121,
    chin: 102.8,
    skin: 0xc79e87,
    eye: 32.2,
    span: 16.21,
    high: 4.76,
    low: 3.69,
    slant: 1.62,
    bridge: 1.08,
    nose: 17.25,
    lip: 25.3,
    lipY: -59.4,
    full: 0.965,
    brow: 1.65,
    iris: 6.33,
    cheek: 3.52,
    jaw: 1.04,
    earY: -9
  }
];
function curve(table, t, col) {
  let i = 0;
  while (i + 2 < table.length && t > table[i + 1][0]) i++;
  const a = table[max(0, i - 1)],
    b = table[i],
    c = table[i + 1],
    d = table[min(table.length - 1, i + 2)];
  const l = c[0] - b[0],
    u = clamp((t - b[0]) / l);
  return (
    lerp(b[col], c[col], ss(u)) +
    l * u * (1 - u) * (((1 - u) * (c[col] - a[col])) / (c[0] - a[0]) - (u * (d[col] - b[col])) / (d[0] - b[0]))
  );
}
export function design(id) {
  const p = { ...profiles[id], male: id >= 2 },
    w = p.w,
    j = p.jaw,
    f = p.male ? 1 : 0;
  // width, front, temporal plane, occipital projection, from the chin to the crown.
  const rings = [
    [-104, 0.1, 56, 54, 53],
    [-102, (id === 3 ? 15 : id === 0 ? 11.27 : 11.9) * j, 66 + f, 46, 32],
    [-98, [19.9, 18, 22, 24][id] * j, 72 + f * 2, 38, 15],
    [-91, (id === 3 ? 34 : id === 0 ? 30.7 : id === 2 ? 31 : 28.8) * j, 75 + f * 2, 25, -6],
    [-81, (id === 3 ? 45 : id === 0 ? 43.5 : id === 2 ? 42 : 39) * j, 76 + f * 2, 12, -25],
    [-72, (id === 3 ? 53 : id === 0 ? 52.6 : id === 2 ? 49.6 : 46.6) * j, 77 + f * 2, 2, -66.7],
    [-56, (id === 3 ? 59 : id === 0 ? 61.6 : id === 2 ? 58 : 57.0) * j, 81 + f, -2, -76.2],
    [-38, w * (id === 0 ? 0.932 : id === 3 ? 0.932 : 0.898), 83 + f, 0, -88],
    [-20, w * 0.967, 82, 0, -96],
    [-6, w * 0.982, 82, -3, -101],
    [8, w * 0.973, 83 + f, -4, -104],
    [22, w * 0.967, 86 + f, -7, -105],
    [38, w * 0.985, 85, -8, -103],
    [56, w, 80, -10, -97],
    [70, w * 0.956, 71, -12, -91],
    [85, w * 0.86, 58, -14, -80],
    [100, w * 0.67, 39, -16, -65],
    [110, w * 0.441, 17, -17, -47],
    [115, w * 0.17, -4, -17, -30],
    [116, 0.01, -17, -17, -17.01]
  ];
  const ring = y => {
    const t = y * (y < 0 ? 104 / p.chin : 116 / p.h);
    return [1, 2, 3, 4].map(i => curve(rings, t, i));
  };
  p.ring = ring;
  p.scalp = (a, y) => {
    const [r, F, C, R] = ring(y),
      q = cos(a);
    return [sin(a) * r, y, C + (q > 0 ? F - C : C - R) * q + (q > 0 ? 22 * q * (1 - q) : 0)];
  };
  return p;
}
function eyeAt(p, x) {
  const t = (abs(x) - p.eye) / p.span;
  const shape = pow(max(0, 1 - t * t), p.male ? 0.867 : 0.81) * (1 - 0.052 * t);
  const incline = 0.78 * p.slant * t + (p.id === 3 ? 0.1 : 0.36) * t * t;
  const upper = incline + shape * (p.high - (p.male ? 0.44 : 0.31) * t),
    lower = incline - shape * p.low;
  return { t, upper, lower, shape, incline };
}
function cheekLift(eye, smile) {
  return eye.shape * smile * (1.17 + 0.44 * eye.t);
}
function lid(p, x, k, s, eye = eyeAt(p, x)) {
  const { t, upper, lower, shape, incline } = eye;
  const close = incline - (2.24 - 0.29 * t) * shape,
    smile = s.smile || 0,
    blink = s.blink || 0;
  return (
    // Smile and blink are separate additive targets. Lift both margins
    // equally so a complete blink also seals on a smiling face.
    lerp(k > 0 ? upper : lower, close, blink) + cheekLift(eye, smile) + shape * (s.brow || 0) * (k > 0 ? 0.86 : -0.15)
  );
}
function dome(p, x, y) {
  const t = abs(x) - p.eye;
  return (
    81.1 - 0.0202 * (t * t + y * y) - 0.306 * t + 0.178 * t * B(t, 10.2) + (p.id === 3 ? -0.12 : p.male ? 0.76 : -0.18)
  );
}
// Radius of the bridge and projection are independent. The tip rolls into
// a short columella, the wings sit behind it and the alar groove dissolves
// into the nasolabial plane.
const nasalProfile = [
  [-55, 0],
  [-12, 2.7],
  [0, 5.24],
  [8, 7.5],
  [17, 11.3],
  [24, 14.5],
  [29, 16.21],
  [31, 16.15],
  [34, 14.3],
  [36.5, 10.56],
  [39, 6.63],
  [42, 3.2],
  [48, 0.79],
  [63, 0]
];
// Warp only the lower nose. Both nostril pigment and relief use the
// same inverse chart so that the crease stays attached when the tip turns.
function nasalX(p, x, y) {
  return x / (1 + (p.alaScale - 1) * B(y + 31, 12));
}
function nasalY(p, x, y) {
  return y - p.tipLift * B(x, 11.8) * B(y + 30, 11);
}
function nose(p, x, y) {
  if (p.alaScale !== undefined) {
    x = nasalX(p, x, y);
    y = nasalY(p, x, y);
  }
  if (p.id === 3) {
    const d = -y,
      arch = curve(nasalProfile, d, 1);
    const side = B(x - 11.2, 5.4) + B(x + 11.2, 5.4);
    const width = 11.8 - 1.56 * B(d - 30, 8.7) - 5.3 * B(d - 42, 7.7);
    const bridge = (arch * (p.nose / 17.25) + (p.bridge - 1.08) * 6.5 * B(d - 5, 21)) * B(x, width);
    const wing = (4.9 * side + 0.81 * B(x, 18)) * B(d - 32.7, 6.2);
    const ala =
      0.94 * B(abs(x) - 16, 2.36) * B(d - 34.5, 4) +
      1.02 * B(abs(x) - 8.9, 3.2) * B(d - 37 + 0.36 * (abs(x) - 8), 1.47);
    return bridge + wing - ala;
  }
  const q = y * (p.id === 3 ? 0.824 : p.male ? 0.871 : 0.845),
    ax = abs(x);
  return (
    p.bridge * ((p.id === 3 ? 7.65 : 6.78) * B(q + 5, 22) * B(x, 10.55) + 3.7 * B(q + 16, 13) * B(x, 7.72)) +
    (p.nose - 5) * B(q + 23.95, p.id === 3 ? 9.4 : 8.24) * B(x, 9.3) +
    (p.id === 3 ? 2.32 : p.male ? 2.94 : 3.48) * B(x, 5.58) * B(q + 30.5, 4.47) +
    (4.15 + p.male * 1.14) *
      (p.id === 3 ? B(x - 11.3, 5.26) + B(x + 11.3, 5.26) : B(ax - 10.29, 4.85)) *
      B(q + 26.89, 5.44) -
    (p.id === 3 ? 0.73 : 1.05) * B(ax - 8.22, 3.9) * B(q + 29.51 - 0.22 * (ax - 8), 1.6)
  );
}
function relief(p, x, y) {
  const ax = abs(x),
    dx = ax - p.eye,
    m = y - p.lipY;
  return (
    nose(p, x, y) +
    (p.id === 3
      ? 1.23 * (B(x - 13, 12) + B(x + 13, 12)) * B(y - 14, 14) -
        1.07 * B(ax - 52, 13) * B(y + 39, 18) -
        0.33 * B(ax - 17 + 0.36 * (y + 35), 5.5) * B(y + 42, 10) +
        1.91 * B(x, 24) * B(m + 31, 13) -
        0.43 * B(x, 5) * B(m + 36, 8) +
        1.72 * (B(x - 10, 14) + B(x + 10, 14)) * B(m, 16)
      : 0) +
    (3.6 + p.male * 2.8) * B(dx, 22) * B(y - 15, p.id === 3 ? 11 : 10) -
    (p.id === 3 ? 3.73 : p.male ? 2.69 : 3.3) * B(dx, 22) * B(y - 1, 12) +
    p.cheek * B(ax - 42, 20) * B(y + 19 - (p.cheekRise ?? 0), 18) +
    1.02 * B(ax - 29, 22) * B(y + 13, 14) +
    (p.male ? 0.25 : 0.98) * B(ax - 38, 19) * B(y + 37, 16) -
    (p.id === 3 ? 1.08 : p.male ? 0.81 : 0.18) * B(ax - 48, 14) * B(y + 46, 16) +
    2.17 * B(x, 26) * B(m, 16) -
    (p.id === 3 ? 0.88 : p.male ? 1.08 : 1.31) * B(ax - 32 + 0.34 * m, 13) * B(m + 3, 21) +
    0.77 * (B(x - 9, 8) + B(x + 9, 8)) * B(y + 16, 15) -
    (p.id === 3 ? 0.43 : 0.63) * B(x, 2.96) * B(m - 12, 6) +
    0.6 * (B(x - 4, 2.9) + B(x + 4, 2.9)) * B(m - 10, 6.8) -
    1.36 * B(x, 15) * B(m + 13, 6.26) +
    (1.68 + (p.id === 3 ? 0.37 : 1.26 * p.male)) * B(x, 17) * B(m + 31, 12)
  );
}
function baseZ(p, x, y, row = p.ring(y)) {
  const [w, F, C] = row,
    q = sqrt(max(0, 1 - (x / w) ** 2));
  return C + (F - C) * q + 22 * q * (1 - q) + ss(q * 2.1) * relief(p, x, y);
}
function contour(p, x) {
  const t = abs(x) / p.lip;
  const b = max(0, 1 - t ** 2.17);
  const line =
    (p.corner ?? 0) * ss(t) +
    (p.id === 3 ? 0.17 * t * B(t - 0.9, 0.36) : 0) +
    0.54 * B(t - 0.39, 0.31) -
    0.23 * B(t, 0.21) +
    [1.54, 1.27, 1.18, 0.79][p.id] * pow(min(1, t), 2.1);
  const top =
    p.full * (4.82 + (0.94 + (p.cupid ?? 0)) * B(t - 0.37, 0.26) - (0.25 + 0.5 * (p.cupid ?? 0)) * B(t, 0.22)) * b;
  const lower = p.full * 7.85 * b ** 1.23;
  return { t, b, line, top, lower };
}
function skinPoint(p, a, y, k, row, s, color = true) {
  const front = cos(a),
    x = sin(a) * row[0],
    ax = abs(x),
    eye = ax - p.eye;
  if (front < 0) return [x, y, row[2] + front * (row[2] - row[3]), 0.795, 0.786, 0.78];
  const vis = ss(front * 2.1);
  const m = y - p.lipY,
    smile = s.smile || 0,
    jaw = s.jaw || 0,
    purse = s.round || 0,
    raise = s.brow || 0,
    blink = s.blink || 0;
  let z = baseZ(p, x, y, row),
    X = x,
    Y = y;
  let shade = 1,
    red = 0,
    lip = 0;
  if (abs(eye) < 30 && abs(y) < 33) {
    const e = eyeAt(p, x);
    const sided = y > 0 || (y === 0 && k > 0) ? 1 : -1;
    const tilt = e.incline * ss((p.span + 7 - abs(eye)) / 7);
    const diff = abs(e.t) < 1 ? lid(p, x, sided, s, e) : tilt;
    const h = abs(y),
      fall = 1 - ss(h / 18.5);
    Y += diff * fall + raise * 3.7 * B(y - 19, 9) * B(eye, 18);
    // A common depth offset keeps the opposing rims together when
    // blink and smile deltas are composed on the GPU.
    const lift = cheekLift(e, smile) * fall;
    const ball = dome(p, x, Y - lift) + 1.06 + 0.27 * B(h - 0.87, 2.7) + 0.0197 * Y * Y * ss(h / 10);
    const pad = 1 - ss((Math.hypot(eye * 0.69, h * 0.75) - 6.4) / (p.id === 3 ? 15 : 13.89));
    z = lerp(z, ball, pad * ss((ax - 10) / 10));
    if (sided === 1) z -= 0.91 * B(h - 4.85, 1.53) * B(eye, 15) * (1 - blink);
    shade -=
      ((p.id === 3 ? 0.25 : 0.39) * B(h, 3.65) +
        (p.male ? 0.255 : 0.315) * B(h - 4.8, 1.31) * (sided === 1) +
        0.018 * B(y + 8, 5)) *
      B(eye, 18);
    red += (p.male ? 0.226 : 0.58) * B(eye, 22) * B(h, 9);
  }
  // Only the lip band needs the full contour. Jaw rotation elsewhere
  // uses the same attenuation, independent of the upper and lower rims.
  const t = ax / p.lip;
  if (abs(m) < 32 && t < 1.72) {
    const { b, line, top, lower } = contour(p, x);
    const up = m > 0 || (m === 0 && k > 0),
      rim = up ? top : lower;
    const near = ss((1.7 - t) / 0.7);
    Y +=
      line * near * B(m, 14) +
      smile * (1.26 + (1.41 + (0.39 * (p.id % 2 ? 1 : -1) * x) / p.lip) * ss((t - 0.26) / 0.74)) * near * B(m, 15) -
      purse * (0.48 + 1.02 * ss(t)) * near * B(m, 10);
    // Round the central opening and keep the commissures in contact.
    const funnel = b ** 1.89 * (1 - 0.67 * t * t);
    Y += (up ? 1 : -1) * (jaw * 1.66 * b ** 1.56 + purse * 2.13 * funnel) * B(m, 13);
    X += sign(x) * (smile * 1.17 * ss(t) - purse * 6.47 * ss(t)) * B(m, 20) * near;
    z += near * (-1.28 * smile * B(t - 1.16, 0.32) * B(m, 11) + purse * 3.77 * B(m, 15.9) * B(t, 0.94));
    if (b > 0) {
      const h = abs(m),
        v = h / (rim + 0.01);
      lip = ss((rim + 3.66 - h) / 6.55) * ss(b * 3.4);
      // Leave a fine relief at contact for the wet line. A completely
      // welded edge averages the two opposing lip normals.
      const volume = lerp(up ? 3.12 : 3.51, up ? 2.85 : 3.79, ss(h / 1.66));
      z += volume * p.full * B(v - 0.48, 0.62) * pow(b, 0.71) - 0.87 * B(h, 1.39);
      shade -= (p.male ? 0.426 : 0.524) * B(h, 1.18) * b;
    }
    shade -= 0.29 * B(t - 0.965, 0.165) * B(m - 1.19, 2.1);
  }
  if (p.id === 3) {
    const infra = B(eye, 16);
    const bag = y + 9.4 - 0.0072 * eye * eye - 0.067 * eye;
    z += (0.65 * B(bag - 2.4, 4.2) - 0.39 * B(bag, 1.83)) * infra;
    shade -= 0.092 * B(bag, 1.51) * infra + 0.037 * B(ax - 17 + 0.38 * (y + 35), 3.6) * B(y + 44, 11);
    const beard = ss((abs(x) - 23) / 19) * ss((-y - 55 + 0.33 * ax) / 21) * ss((front - 0.04) / 0.25);
    shade *= 1 - 0.082 * beard;
  }
  const fold = B(ax - 42, 15) * B(y + 22 - (p.cheekRise ?? 0), 15);
  // Malar pad, modiolus and the sides of the mouth follow the mouth
  // morphs on a fixed topology. Fall off before reaching the eyelid.
  const sideWall = B(ax - 30, 13) * B(m - 9, 17) * ss((-y - 8) / 14) * vis;
  const midCheek = B(ax - 38, 18) * B(y + 26, 15) * ss((-y - 9) / 16) * vis;
  X += sign(x) * ((-0.48 * jaw - 1.56 * purse + 0.57 * smile) * sideWall - 0.83 * jaw * midCheek);
  z += (-1.29 * jaw - 0.87 * purse + 1.46 * smile) * midCheek + (0.39 * jaw + 0.79 * purse - 0.32 * smile) * sideWall;
  Y += (-0.93 * jaw - 0.48 * purse + 1.54 * smile) * midCheek + (0.73 * smile - 0.4 * purse) * sideWall;
  const crease = B(ax - 21 + 0.39 * (m - 9), 3.9) * B(m - 10.5, 13.2);
  z -= crease * (0.73 * smile + 0.23 * jaw);

  // Lift the lateral cheek crest as well as the anterior pad. A difference
  // of bells keeps the zygoma on the cheek, below the eye and off the ear.
  if (p.cheekRise) {
    const crest = B(y + 20 - p.cheekRise, 14) - B(y + 20, 14);
    X += sign(x) * 3.72 * crest * B(ax - 58, 13) * ss(front / 0.47) * ss((-y - 3) / 12);
  }
  const asym = [0.014, -0.012, 0.011, -0.017][p.id];
  X *= 1 + asym * sign(x) * B(y + 19, 48) * vis;
  Y += Math.tanh(x / 18) * asym * 42 * B(y + 42, 24) * vis;
  Y += smile * 2.07 * fold;
  z += smile * 1.61 * fold;
  // The maxilla stays still. Follow the mandible with the lower lip
  // while the upper lip stays anchored just below the philtrum.
  const amount = ss((-y - 21) / 52) * ss(front * 1.8);
  if (jaw) {
    const b = max(0, 1 - t ** 2.17);
    const fixed = m > 0 || (m === 0 && k > 0) ? 0.93 : 0.28;
    const o = jaw * amount * (1 - fixed * b ** 1.47 * B(m, 18)) * 0.143,
      az = z + 8,
      ay = Y + 20;
    z = -8 + az * cos(o) + ay * sin(o);
    Y = -20 + ay * cos(o) - az * sin(o);
  }
  // Morph targets and brow fitting consume coordinates only.
  if (!color) return [X, Y, z, 0, 0, 0];
  const nx = p.alaScale === undefined ? ax : nasalX(p, ax, y);
  const q = (p.tipLift === undefined ? y : nasalY(p, nx, y)) * (p.id === 3 ? 0.824 : p.male ? 0.871 : 0.845);
  const nostril = B(nx - (p.id === 3 ? 8.8 : 7.7), p.id === 3 ? 3.32 : 3.18) * B(q + 29.98 + 0.32 * (nx - 8), 1.17);
  shade -= (p.id === 3 ? 0.61 : 0.596) * nostril + 0.128 * B(q + 30, 3.5) * B(ax, 14) + 0.083 * B(m + 13, 5) * B(x, 20);
  shade *= 0.78 + 0.22 * ss(front * 1.7);
  shade *= 1 - 0.29 * ss((y - 24) / 35);
  red += (p.male ? 0.3 : 0.48) * fold + 0.48 * B(ax, 13) * B(q + 25, 9);
  const base = [shade, shade * (1 - 0.237 * red), shade * (1 - 0.186 * red)];
  const pigment = [
    [0.69, 0.274, 0.319],
    [0.59, 0.16, 0.18],
    [0.735, 0.436, 0.387],
    [0.713, 0.492, 0.463]
  ][p.id];
  return [X, Y, z, ...base.map((c, i) => lerp(c, pigment[i] * shade, lip * vis))];
}

// The lids and lips have two rims. Only their middle portion opens.
// Single skin sheet, with a sloping jaw, the floor of the mouth,
// then a soft arc through the throat to the fixed collar.
function jawStrip(p, a, s, color) {
  const cs = cos(a),
    sn = sin(a),
    f = max(0, cs),
    back = max(0, -cs),
    jaw = s.jaw || 0;
  const m = -p.lipY,
    r0 = p.ring(-m);
  const outer = p.male ? m + (p.id === 3 ? 10.9 : 14.6) : m + (p.id === 0 ? 8.1 : 12);
  const angleWidth = p.male ? r0[0] * (p.id === 2 ? 0.849 : 0.914) : p.id === 1 ? 46.8 : 45.2;
  const h0 =
    outer + (p.chin - 0.8 - outer) * f ** (p.id === 3 ? 2.6 : p.male ? 2.23 : 2.2) + (p.male ? 1.1 : 7.5) * back;
  // Change the chin pad only, taper beneath the jaw before the throat.
  const chinScale = 1 + (p.chinWidth ?? 0) * ss((f - 0.44) / 0.56);
  const jawAt = v => {
    const h = lerp(m, h0, v);
    const w =
      (p.id === 3 ? (1.63 + 3.2 * f * f) * sin(PI * v) : 0) +
      lerp(r0[0], angleWidth - (p.male ? 2.3 : 3.45) * f * f, v) -
      1.63 * f * sin(v * PI);
    const c = lerp(r0[2], -1.81, ss(v));
    const full = p.ring(-min(h, p.chin - 2.43))[1];
    const F = lerp(full, p.id === 3 ? 64.1 : p.male ? 65.9 : 62.1, ss((v - 0.84) / 0.207));
    const R = lerp(r0[3], -64.57, v * (1.47 - 0.47 * v));
    const skin = skinPoint(p, a, -h, -1, [w, F, c, R], s, color);
    skin[0] *= 1 + (chinScale - 1) * ss((v - 0.23) / 0.73);
    // A broad value transition below the gonion follows the angle of the jaw.
    for (let j = 3; j < 6; j++) skin[j] = lerp(skin[j], 0.9 - 0.064 * f - 0.009 * (j - 3), ss(v) * 0.74);

    return skin;
  };
  const neck = (depth, k) => {
    const [x, y, z] = p.neck(a, depth),
      weight = 1 - ss((depth - 100) / 50);
    const tuck = 10 * ss((depth - 184) / 7);
    const shade = 0.076 + 0.099 * weight + 0.063 * B(depth - 145, 19) * B(abs(a) - 1.12, 0.42);
    return [
      x * (1 - (p.male ? -0.021 : 0.09) * weight) - sn * tuck,
      y + 6,
      z - 4.2 * weight + 3.42 * weight * back - cs * tuck,
      1 - 0.91 * shade,
      1 - shade,
      1 - 1.05 * shade
    ];
  };
  const floor = (w, sideD, apexD, center, tip, rear, dark, open) => {
    const z = lerp(center, cs > 0 ? tip : rear, abs(cs)),
      d =
        lerp(
          sideD + (outer - 62.3) * Math.max(0, (110 - sideD) / (110 - 62.3)),
          apexD + ((p.chin - 94) * (118 - apexD)) / (118 - 95.57),
          f ** (p.id === 3 ? 2.44 : p.male ? 2.34 : 2.38)
        ) +
        back * (p.male ? 1.1 : 6.2) * (1 - ss((sideD - 65) / 35));
    const tendon = 1.7 * B(abs(a) - (1.45 - 0.01 * (d - 67)), 0.28);
    const shade = 0.096 + dark * (0.033 + 0.35 * f) - 0.03 * tendon;
    return [
      (w + tendon + (angleWidth - 45.19) * Math.max(0, (100 - sideD) / 36)) * sn,
      -d - open * jaw * (0.32 + 0.68 * f),
      z - 0.47 * open * jaw * f,
      1 - shade,
      1 - shade * 1.078,
      1 - shade * 1.11
    ];
  };
  // Use the same collar anchor as the torso. The submental curve
  // follows jaw opening at the front, tapering continuously into the throat.
  function underChin(i, legacy) {
    if (p.id !== 3 && p.id !== 2) return legacy;
    const side = 1 - f;
    const sunken = [0.31, 0.48, 0.58, 0.53, 0.34, 0.19, 0.1][i];
    const section = neck([102, 107, 112, 117, 124, 134, 144][i]);
    const anchor = neck(154);
    const frontDistance = Math.max(20, -anchor[1] - p.chin - 0.53);
    const atChin = p.chin + 0.53 + [0, 0.073, 0.185, 0.335, 0.508, 0.678, 0.827][i] * frontDistance;
    const frontZ = [51.4, 42.2, 36.1, 32.6, 31.2, 31.15, 33.4][i] - (p.id === 2 ? 2.6 : 0);
    const height =
      [76.5, 82.3, 89.3, 99.3, 109.8, 118.2, 128.1][i] + (outer - 70.3) * [0.95, 0.74, 0.5, 0.23, 0.06, 0, 0][i];
    const d =
      lerp(height, atChin, pow(f, 2.38)) + [10.25, 9.63, 8.95, 7.55, 5.44, 3.39, 1.45][i] * jaw * (0.11 + 0.89 * f);
    const center = [-5.6, -9.6, -13.1, -16.4, -18.4, -19.4, -20.2][i];
    const w = (p.id === 3 ? [51.5, 49.8, 48.5, 47.9, 47.7, 47.95, 49.4] : [45.2, 43.7, 42.2, 41.4, 41.7, 42.5, 44.3])[
      i
    ];
    const drift = (angleWidth - (p.id === 3 ? 55.3 : 50)) * [0.78, 0.6, 0.37, 0.14, 0, 0, 0][i];
    const blend = [0.0, 0.0, 0.0, 0.02, 0.082, 0.13, 0.28][i];
    const shadow = 0.14 + sunken * (0.075 + 0.275 * f) - 0.021 * B(abs(a) - 1.16, 0.28);
    const measured = [
      (w + drift + 0.81 * B(abs(a) - 1.14, 0.28)) * sn,
      -d,
      center + (frontZ - center) * f - jaw * f * [5.6, 4.2, 2.9, 1.4, 0.5, 0.25, 0][i],
      1 - shadow,
      1 - shadow * 1.07,
      1 - shadow * 1.1
    ];
    const influence = ss((cs + 0.52) / 0.77);
    return legacy.map((v, n) => lerp(v, lerp(measured[n], section[n], n === 1 && i >= 4 ? 0.03 : blend), influence));
  }
  const lower = [
    jawAt(0.924),
    jawAt(1),
    underChin(0, floor(40.2, 69.5, 95.57, -5.8, 51.11, -62.76, 0.26, 8.59)),
    underChin(1, floor(36.7, 76.3, 97.55, -11.8, 41.36, -61.41, 0.391, 7.26)),
    underChin(2, floor(34.8, 85.2, 101.75, -15.6, 33.65, -60.77, 0.446, 5.9)),
    underChin(3, floor(34.4, 99.8, 109.9, -17.8, 28.26, -61.75, 0.317, 3.4)),
    underChin(4, neck(124)),
    underChin(5, neck(134)),
    underChin(6, neck(144)),
    neck(154),
    neck(164),
    neck(172),
    neck(179),
    neck(184),
    neck(187),
    neck(191)
  ];
  for (let i = 2; i < 6; i++) lower[i][0] *= 1 + (chinScale - 1) * [0.91, 0.59, 0.25, 0.05][i - 2];
  // Interpolate with shared end tangents. No duplicate vertices beneath the jaw.
  return i => {
    if (i < 30) return jawAt(i / 30);
    const step = 1 + (i - 30) / 3,
      j = min(lower.length - 2, Math.floor(step)),
      t = step - j;
    const A = lower[j - 1],
      B = lower[j],
      C = lower[j + 1],
      D = lower[min(lower.length - 1, j + 2)];
    return B.map(
      (b, n) =>
        b + 0.5 * t * (C[n] - A[n] + t * (2 * A[n] - 5 * b + 4 * C[n] - D[n] + t * (3 * (b - C[n]) + D[n] - A[n])))
    );
  };
}
// Fair each longitudinal curve in physical distance, rather than sample index.
// The dense lip rows and coarser nape rows otherwise leave visible steps.
// Keep the mouth free and use the same boundary on both sides of the lip ring.
function fairProfile(row, a) {
  const distances = [0],
    n = row.length;
  for (let i = 1; i < n; i++) {
    const p = row[i],
      q = row[i - 1];
    distances.push(distances[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }
  const side = ss((0.907 - cos(a)) / 0.44);
  return row.map((p, i) => {
    const zone = ss((-p[1] - 26) / 24) * (1 - ss((-p[1] - 104) / 38));
    const mix = zone * max(side, ss((-p[1] - 70) / 15));
    if (mix < 0.001) return p;
    const radius = ss((-p[1] - 96) / 15) * 1.6 + 3.91 + side * 5.34;
    const next = [0, 0, 0, 0, 0, 0];
    let total = 0;
    // Distances increase along this profile. Keep the original summation
    // order, including both ends of the kernel and coincident rows.
    let start = i;
    while (start > 1 && distances[i] - distances[start - 1] <= 3.2 * radius) start--;
    for (let j = max(1, start); j < n - 1; j++) {
      const d = distances[i] - distances[j];
      if (-d > 3.2 * radius) break;
      const weight = exp(-0.5 * (d / radius) ** 2) * (distances[j + 1] - distances[j - 1]);
      total += weight;
      for (let c = 0; c < 6; c++) next[c] += weight * row[j][c];
    }
    return next.map((value, c) => lerp(p[c], value / total, mix));
  });
}
function skin(g, p, s, color) {
  const m = { ...g.surface('skin', p.skin, 0.67), tag: 'skin' };
  const angles = [];
  for (let i = 0; i <= 212; i++) {
    const t = (i - 106) / 106;
    angles.push(t * 0.87 + sign(t) * abs(t) ** 7 * (PI - 0.87));
  }
  for (const x of [p.eye - p.span, p.eye + p.span])
    for (const k of [1, -1]) angles.push(k * Math.asin(x / p.ring(0)[0]));
  angles.sort((a, b) => a - b);
  const rows = [-p.chin];
  let y = -p.chin;
  const add = to => {
    const n = Math.ceil((to - y) / (abs(to) < 71 ? 1.36 : 2.6));
    for (let i = 1; i <= n; i++) rows.push(lerp(y, to, i / n));
    y = to;
  };
  add(-p.chin + 4);
  add(p.lipY - 12);
  add(p.lipY);
  rows.push(y);
  add(p.lipY + 11);
  add(-18);
  add(0);
  rows.push(y);
  add(17);
  add(38);
  add(69);
  add(p.h - 3);
  add(p.h);
  const rings = rows.map(v => p.ring(v));
  const n = angles.length - 1,
    l = rows.length - 1;
  // The two lip edges turn inward, so oblique views see the inside of the mouth.
  const lipRow = rings[rows.indexOf(p.lipY)];
  const lipAngles = angles.filter(a => abs(a) <= Math.asin(p.lip / lipRow[0]) + 0.018);
  for (const k of [-1, 1]) {
    const rim = [];
    g.grid(g.surface('standard', 0x551c21, 0.86), lipAngles.length - 1, 4, (u, v) => {
      const i = Math.round(u * (lipAngles.length - 1)),
        a = lipAngles[i];
      const [x, y, z] = (rim[i] ??= skinPoint(p, a, p.lipY, k, lipRow, s, false));
      return [x * (1 + 0.14 * v), y + k * 1.4 * v, z - 0.04 - v * (17 + 10 * (s.jaw || 0))];
    });
  }
  // Duplicate the lip and eye rows without stitching edges across an opening.
  const count = 30 + 14 * 3;
  const iLip = rows.indexOf(p.lipY) + 1,
    iEye = rows.indexOf(0);
  // A profile is smoothed along one meridian only. The two lower grids
  // request the same columns, and play never requests the other meridians.
  const profiles = [];
  function profile(j) {
    if (profiles[j]) return profiles[j];
    const angle = angles[j];
    const at = jawStrip(p, angle, s, color);
    const strip = Array.from({ length: count + 1 }, (_, k) => at(count - k));
    fitMandible(strip, p, angle);
    const top = rows
      .slice(iLip, iEye + 1)
      .map((y, k) => skinPoint(p, angle, y, k === 0 ? 1 : -1, rings[iLip + k], s, color));
    const curve = fairProfile([...strip, ...top.slice(1)], angle);
    if (color && p.id === 3) {
      // Jaw colour is defined over the curved surface. The chin and the sides
      // of the face can map to the same point in front projection.
      const a = abs(angle),
        row = curve;
      for (let i = 0; i < row.length; i++) {
        const q = row[i],
          x = abs(q[0]),
          h = -q[1],
          z = q[2];
        const crown = ss((i - 16) / 16) * ss((2 - a) / 0.48);
        const chin = ss((h - 77 + 0.18 * x) / 19) * ss((z - 19) / 35);
        const temple = ss((0.86 - abs(a - 1.15)) / 0.5) * ss((h - 59 + 0.32 * x) / 21);
        const burn = ss((a - 0.83) / 0.43) * ss((h + 4) / 29);
        const ink = (0.114 * chin + 0.162 * temple + 0.09 * burn) * crown;
        for (let c = 3; c < 6; c++) q[c] *= 1 - ink * (1 - (c - 3) * 0.165);
      }
    }
    const lip = abs(sin(angle) * lipRow[0]) > p.lip || cos(angle) < 0 ? curve[count] : top[0];
    profiles[j] = { curve, lip };
    return profiles[j];
  }
  g.grid(m, n, count, (u, v) => profile(Math.round(n * u)).curve[Math.round(count * v)]);
  g.grid(m, n, iEye - iLip, (u, v) => {
    const row = profile(Math.round(n * u));
    return v === 0 ? row.lip : row.curve[count + Math.round(v * (iEye - iLip))];
  });
  g.grid(m, n, l - iEye - 1, (u, v) => {
    const i = iEye + 1 + Math.round(v * (l - iEye - 1));
    return skinPoint(p, angles[Math.round(n * u)], rows[i], 1, rings[i], s, color);
  });
}
function eyes(g, p, s) {
  const iris = { ...g.surface('eye', 0xffffff, 0.36), tag: 'eye', eye: p.eye },
    lash = g.surface('standard', p.id === 3 ? 0x38251f : 0x1c0d14, 0.64);
  const brow = g.surface('standard', p.male ? 0x322525 : 0x573636, 0.76),
    glow = g.surface('standard', 0xfff4da, 0.12, 0, 0.6);
  for (const side of [-1, 1]) {
    const xAt = t => side * (p.eye + t * p.span) * (1 + side * [0.014, -0.012, 0.011, -0.017][p.id] * 0.86);
    // Smooth corneal caps stay put behind moving eyelids. Iris, pupil, limbal ring and wet highlights are procedural.
    g.grid(iris, 54, 23, (u, v) => {
      const t = side * (u * 2 - 1),
        x = xAt(t),
        h = eyeAt(p, x),
        y = lerp(h.lower - 0.42, h.upper + 1.05, v);

      const rim = clamp(0.87 - 0.43 * abs(t) ** 2 - 0.55 * B(y - h.upper, 3.68) - 0.047 * B(y - h.lower, 1.6));
      return [
        x,
        y,
        dome(p, x, y) - 4.5 * pow(abs(t), 3) * (s.blink || 0),
        rim + 0.17 * B(t + 0.9, 0.112),
        rim * (0.98 - 0.43 * pow(abs(t), 4)),
        rim * (0.97 - 0.29 * pow(abs(t), 4))
      ];
    });
    const upper = u => {
      const t = u * 2 - 1,
        x = xAt(t),
        y = lid(p, x, 1, s);
      return [x, y, dome(p, x, y) + 1.66];
    };
    g.strand(
      lash,
      64,
      upper,
      u => (p.male ? 0.48 : 1.08) * (0.02 + 0.97 * pow(sin(PI * u), 0.57)) * (0.43 + u * 1.22),
      0.64
    );
    const lower = u => {
      const x = xAt(u * 2 - 1),
        y = lid(p, x, -1, s);
      return [x, y, dome(p, x, y) + 1.39];
    };
    g.strand(g.surface('standard', 0x7a4236), 56, lower, u => 0.24 * pow(sin(PI * u), 0.66), 0.75);
    const root = g.surface('standard', 0x35171e, 0.72),
      fringe = g.surface('standard', 0x3a171a, 0.74);
    for (let k = 0; k < 44; k++) {
      const u = 0.084 + k * 0.02087 + 0.006 * sin(k * 5),
        [x, y, z] = upper(u);
      const r = (p.male ? 0.49 : 0.955) * (0.41 + 0.71 * u) * (0.84 + 0.2 * sin(k * 3.43));
      g.strand(
        k % 3 === 1 ? root : lash,
        5,
        t => [
          x + side * r * (u - 0.19) * 4.01 * t,
          y + r * (3.13 * t * t - 1.05 * t * t * t) - (s.blink || 0) * t * 3.4,
          z + r * (4 * t - 1.14 * t * t)
        ],
        t => (0.186 + 0.088 * u) * (1 - t * 0.951),
        0.92,
        4
      );
    }
    for (let k = 0; k < 33; k++) {
      const u = 0.129 + k * 0.0254 + 0.00787 * sin(k * 1.74),
        [x, y, z] = lower(u);
      const r = (p.male ? 0.29 : 0.59) * pow(sin(PI * u), 0.44) * (0.79 + 0.22 * sin(k * 5.71));
      g.strand(
        k % 4 === 0 ? root : fringe,
        4,
        t => [
          x + side * r * (u - 0.325) * 6.42 * t + r * 0.62 * t * t,
          y - r * (4.34 * t - 1.23 * t * t),
          z + r * (2.61 * t - 0.72 * t * t)
        ],
        t => 0.122 * (1 - 0.91 * t),
        0.92,
        3
      );
    }
    const [ox, oy, oz] = upper(0.92);
    g.strand(
      lash,
      11,
      t => [ox + side * t * (p.male ? 1.6 : 4.1), oy + (p.male ? 0.55 : 2.45) * t * t - 1.1 * t, oz - 4 * t],
      t => 1.05 * (1 - t) ** 0.91,
      0.44,
      5
    );
    // Individual brush tapers along a curved supraorbital ridge.
    const row = (u, v) => {
      const x = side * lerp(p.eye - p.span - (p.id === 3 ? 3 : 1.68), p.eye + p.span + (p.id === 3 ? 10 : 8), u);
      const thick =
        (2.58 - 1.24 * u) *
        p.brow *
        (p.male ? 1.09 : 0.96) *
        (1 - (p.id === 3 && side === -1 ? 0.86 * B(u - 0.608, 0.022) : 0)) *
        (0.045 + 0.955 * pow(sin(PI * u ** 0.82), 0.72));
      const y =
        (p.browLift ?? 0) * sin(PI * u ** 1.29) +
        (p.tailRise ?? 0) * ss((u - 0.18) / 0.82) +
        side * [0.22, -0.41, -0.26, 0.36][p.id] +
        [13.6, 13, 12.7, 10.88][p.id] +
        [6.6, 8.85, 6.87, 9.34][p.id] * u +
        ((p.male ? 1.52 : 0.96) + 2.01 * (s.smile || 0)) * (1 - u) ** 1.57 +
        [2.1, 2.2, 1.9, 1.56][p.id] * sin(PI * u) -
        [5.31, 3.3, 4.2, 3.6][p.id] * u ** 5 +
        v * thick +
        4.34 * (s.brow || 0) * (1 - 0.61 * u) -
        0.81 * (s.smile || 0) * u;
      // Solve in the animated skin's coordinates, including the brow pad.
      // A neutral-depth eyebrow can otherwise disappear into the raised forehead.
      let sy = y,
        surface;
      for (let n = 0; n < 4; n++) {
        const ring = p.ring(sy),
          a = Math.asin(x / ring[0]);
        surface = skinPoint(p, a, sy, 1, ring, s, false);
        sy += y - surface[1];
      }
      return [surface[0], y, surface[2] + 0.51 + 0.41 * (1 - v * v)];
    };
    if (p.id === 3) {
      const core = g.surface('standard', 0x513a31, 0.83),
        accent = g.surface('standard', 0x382622, 0.84);
      const hairTone = g.surface('standard', 0x251a18, 0.76);
      g.grid(core, 56, 5, (u, v) => row(u, (v - 0.5) * 1.27));
      for (let k = 0; k < 192; k++) {
        const t = k / 207,
          drift = sin(5.2163 * k) * 0.75 + cos(2.147 * k) * 0.19;
        const z0 = 0.14 + 0.07 * Math.cos(81 * k);
        const tilt = (0.93 - 0.84 * t) * (0.91 + 0.37 * sin(k * 0.733));
        g.strand(
          k % 3 ? hairTone : accent,
          4,
          j => {
            const [x, y, z] = row(min(1, t + 0.084 * j), drift * 0.89 + tilt * (j - 0.56));
            return [x, y, z + z0 + 0.39 * sin(PI * j)];
          },
          j => (0.196 + 0.042 * cos(21 * k)) * (1 - 0.96 * j),
          0.67,
          3
        );
      }
      continue;
    }
    g.grid(brow, 46, 6, (u, v) => row(u, 1.17 * v - 0.585));
    for (let i = 0; i < 108; i++) {
      const t = i / 115,
        dy = sin(i * 2.41) * 0.49 + 0.11 * cos(i * 0.684) - 0.22;
      g.strand(
        brow,
        3,
        k => {
          const [x, y, z] = row(t + k * 0.058, dy + (0.56 - 0.35 * t) * k);
          return [x, y, z + 0.1];
        },
        u => (0.108 + 0.018 * sin(i * 3.51)) * (1 - u * 0.93),
        0.6,
        4
      );
    }
  }
}
function mouth(g, p, s) {
  const jaw = s.jaw || 0,
    smile = s.smile || 0,
    purse = s.round || 0;
  const cavity = { ...g.surface('standard', 0x391421, 0.85), cavity: true },
    bone = g.surface('standard', 0xe1ccbf, 0.55);
  // Dental arch behind the lip opening, with a separate lower jaw.
  const depth = x => baseZ(p, x, p.lipY) - 6.85;
  g.grid(cavity, 42, 16, (u, v) => {
    const x = (2 * u - 1) * (p.lip + 6) * (0.66 + 0.34 * ss(v / 0.45));
    return [x, p.lipY - 12 - 18 * jaw + (27 + 18 * jaw) * v, depth(x) - 6 - 14 * jaw * (1 - v) - 4 * (x / p.lip) ** 2];
  });
  for (const lower of [false, true]) {
    g.grid(bone, 72, 4, (u, v) => {
      const x = (2 * u - 1) * 18,
        r = x / 18;
      return [
        x,
        p.lipY +
          (lower ? -11 - 12 * jaw : -2.09 + 0.31 * smile + 0.85 * purse) +
          r * r * 1.86 +
          0.14 * cos((PI * x) / 3.8) +
          6.3 * v,
        depth(x) + 2.06 - (lower ? 3 + 7 * jaw : 0)
      ];
    });
  }
  g.grid(g.surface('standard', 0x933e44), 30, 9, (u, v) => {
    const x = (u - 0.5) * 27;
    return [x, p.lipY - 4.7 - jaw * 5 - v * 5.8, depth(x) - 0.45 - jaw * 7];
  });
}
export function features(g, p, s, color = true) {
  skin(g, p, s, color);
  eyes(g, p, s);
  mouth(g, p, s);
}
// The two pinnae are continuous variable-section shells. The helix rolls into
// the upper root. Cavum, crura and tragus share the same skin as the lobule.
export function ears(g, p) {
  const skin = g.surface('skin', p.skin, 0.72),
    gold = g.surface('standard', 0xe8b460, 0.31, 0.65),
    jade = g.surface('standard', 0x62beaf, 0.23, 0.13);
  const rows = [
    [-26, 0.08, 2.7, 1.6],
    [-24, 5.1, 2.3, 3.24],
    [-20, 7.43, 2.08, 4.5],
    [-15, 8.51, 1.87, 5.45],
    [-8, 10.41, 0.61, 6.72],
    [0, 12.18, -0.74, 7.6],
    [9, 13.38, -2, 8.14],
    [16, 12.95, -3.23, 7.36],
    [21, 10.25, -3.27, 5.8],
    [25, 5.43, -3.5, 3.24],
    [26, 0.06, -3.3, 2.3]
  ];
  for (const side of [-1, 1]) {
    const top = p.earY + 2 + 0.44 * side;
    const sample = (a, t) => {
      const pearl = (p.earPearl ?? 0) * B(t + 20, 7);
      const r = curve(rows, t, 1) * (1 + pearl),
        e = curve(rows, t, 2),
        depth = curve(rows, t, 3);
      const y = top + t * (p.earSpan ?? 1) - 5.1 * pearl,
        v = t / 26,
        c = cos(a),
        s = sin(a),
        z = e + r * s - 0.15 * t - 2.4;
      const root = p.ring(y)[0] - 0.0065 * z * z;
      const u = (z + 2.4 + 0.15 * t - e) / 13;
      const face = ss((c + 0.1) / 0.54);
      const h = sqrt((u * 0.975) ** 2 + ((v - 0.055) * 0.954) ** 2);
      const helix = B(h - 0.868, 0.131) * ss((v + 0.71) / 0.43) * ss((0.77 - u + 0.76 * v) / 0.49);
      const groove = B(h - 0.685, 0.122) * ss((v + 0.61) / 0.35) * ss((0.41 - u + 0.46 * v) / 0.41);
      const ridge = B(u + 0.48 - 0.47 * (v - 0.035) ** 2, 0.15) * B(v + 0.03, 0.56);
      const crus = B(v - 0.317 + 0.28 * u, 0.105) * B(u + 0.134, 0.42);
      const bowl = B(u + 0.035, 0.437) * B(v + 0.164, 0.334);
      const nook = B(u - 0.193, 0.202) * B(v + 0.221, 0.192);
      const tragus = B(u - 0.485, 0.176) * B(v + 0.188, 0.192);
      const tail = B(u + 0.27, 0.21) * B(v + 0.501, 0.138);
      const rim =
        3.96 * helix -
        0.99 * groove +
        2.96 * ridge +
        2.23 * crus -
        2.16 * bowl -
        1.18 * nook +
        2.73 * tragus +
        1.67 * tail;
      const lobule = B(v + 0.81, 0.234);
      const lateral =
        root +
        (p.earStand ?? 0) * ss((0.61 - u) / 1.35) * (0.72 + 0.28 * B(t - 9, 12)) +
        depth * (0.56 + pearl * 0.67) +
        depth * 0.73 * c -
        u * 3.46 +
        face * rim +
        lobule * 1.22 -
        1.1 -
        4.6 * ss((u - 0.63) / 0.37);
      const shade =
        1 -
        0.354 * groove -
        0.419 * bowl -
        0.47 * nook -
        0.07 * lobule -
        0.11 * ss((u - 0.41) / 0.33) -
        0.12 * (1 - face);
      return [side * lateral, y, z, shade * 0.91, shade * (0.767 - 0.22 * bowl), shade * (0.743 - 0.135 * bowl)];
    };
    g.grid(skin, 54, 52, (u, v) => sample(-side * (u - 0.5) * 2 * PI, 25.98 * sin(PI * (v - 0.5))));
    const [x, y, z] = sample(0.29, -20.42);
    g.orb(gold, x, y, z, 2.81, 2.88, 2.87);
    g.orb(jade, x + side * 1.58, y, z + 1.21, 1.62, 1.65, 1.56);
    g.strand(
      gold,
      7,
      t => [x + side * 0.92 * t, y - t * 13, z + 1.29 * t],
      () => 0.46,
      1,
      5
    );
    g.orb(gold, x + side * 0.95, y - 11.31, z + 1.29, 1.4, 1.73, 1.36);
    g.orb(jade, x + side * 0.99, y - 17.88, z + 1.32, 3.02, 6.34, 3.02);
    g.orb(gold, x + side * 0.99, y - 24.12, z + 1.34, 1.61, 1.71, 1.58);
  }
}
