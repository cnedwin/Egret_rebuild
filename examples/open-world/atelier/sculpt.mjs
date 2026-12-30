// SPDX-License-Identifier: Apache-2.0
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
    skin: 0xf1b69a,
    eye: 32.07,
    span: 16.16,
    high: 6.88,
    low: 5.87,
    slant: 2.19,
    bridge: 0.61,
    nose: 14.08,
    lip: 22.19,
    lipY: -56.5,
    full: 1.05,
    brow: 0.89,
    iris: 7.92,
    cheek: 3.17,
    jaw: 0.933,
    earY: -7
  },
  {
    id: 1,
    w: 73,
    h: 114,
    chin: 102,
    skin: 0xeba787,
    eye: 31.4,
    span: 16.29,
    high: 5.3,
    low: 4.06,
    slant: 2.18,
    bridge: 0.98,
    nose: 18,
    lip: 23.25,
    lipY: -54,
    full: 1.04,
    brow: 1.24,
    iris: 6.33,
    cheek: 3,
    jaw: 0.965,
    earY: -8
  },
  {
    id: 2,
    w: 75,
    h: 119,
    chin: 109,
    skin: 0xe0a583,
    eye: 31.52,
    span: 15.88,
    high: 4.95,
    low: 3.82,
    slant: 0.83,
    bridge: 1.09,
    nose: 19.3,
    lip: 24.6,
    lipY: -58,
    full: 0.88,
    brow: 1.29,
    iris: 6.13,
    cheek: 1.95,
    jaw: 1.047,
    earY: -8
  },
  {
    id: 3,
    w: 79,
    h: 119,
    chin: 111,
    skin: 0xb47853,
    eye: 32.8,
    span: 15.5,
    high: 4.42,
    low: 3.46,
    slant: 0.62,
    bridge: 1.32,
    nose: 22.5,
    lip: 26.8,
    lipY: -60.5,
    full: 0.91,
    brow: 1.68,
    iris: 5.77,
    cheek: 3.1,
    jaw: 1.13,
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
  const shape = pow(max(0, 1 - t * t), 0.786) * (1 - 0.061 * t);
  const incline = p.slant * t + 0.82 * t * t;
  const upper = incline + shape * (p.high + 0.41 * t),
    lower = incline - shape * p.low;
  return { t, upper, lower, shape, incline };
}
function lid(p, x, k, s) {
  const { t, upper, lower, shape, incline } = eyeAt(p, x);
  const close = incline - 1.99 * shape,
    smile = s.smile || 0,
    blink = s.blink || 0;
  return (
    lerp(k > 0 ? upper - 0.64 * shape * smile : lower + 1.62 * shape * smile, close, blink) +
    shape * (s.brow || 0) * (k > 0 ? 0.86 : -0.15)
  );
}
function dome(p, x, y) {
  const t = abs(x) - p.eye;
  return 81.1 - 0.0202 * (t * t + y * y) - 0.306 * t + 0.178 * t * B(t, 10.2) + 0.28 * p.male;
}
function nose(p, x, y) {
  const q = y * (p.male ? 0.93 : 0.845),
    ax = abs(x);
  return (
    p.bridge * (6.78 * B(q + 5, 22) * B(x, 10.55) + 3.7 * B(q + 16, 13) * B(x, 7.72)) +
    (p.nose - 5) * B(q + 23.95, 8.24) * B(x, 9.3) +
    3.5 * B(x, 5.58) * B(q + 30.5, 4.47) +
    (4.15 + p.male * 1.14) * B(ax - 10.29, 4.85) * B(q + 26.89, 5.44) -
    1.05 * B(ax - 8.22, 3.9) * B(q + 29.51 - 0.22 * (ax - 8), 1.6)
  );
}
function relief(p, x, y) {
  const ax = abs(x),
    dx = ax - p.eye,
    m = y - p.lipY;
  return (
    nose(p, x, y) +
    (3.6 + p.male * 2.8) * B(dx, 22) * B(y - 15, 10) -
    3.05 * B(dx, 22) * B(y - 1, 12) +
    p.cheek * B(ax - 42, 20) * B(y + 19, 18) +
    1.02 * B(ax - 29, 22) * B(y + 13, 14) +
    0.85 * B(ax - 38, 19) * B(y + 37, 16) +
    2.17 * B(x, 26) * B(m, 16) -
    0.45 * B(x, 2.96) * B(m - 12, 6) +
    0.52 * B(ax - 4, 2.9) * B(m - 10, 6.8) -
    1.36 * B(x, 15) * B(m + 13, 6.26) +
    (2.1 + 1.15 * p.male) * B(x, 17) * B(m + 31, 12)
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
  const line = 0.28 * B(t - 0.42, 0.38) - 0.16 * B(t, 0.21) + [1.1, 0.73, 1.12, -0.37][p.id] * pow(min(1, t), 2.1);
  const top = p.full * (4.82 + 0.94 * B(t - 0.37, 0.26) - 0.25 * B(t, 0.22)) * b;
  const lower = p.full * 7.85 * b ** 1.23;
  return { t, b, line, top, lower };
}
function skinPoint(p, a, y, k, row, s) {
  const front = cos(a),
    x = sin(a) * row[0],
    ax = abs(x),
    eye = ax - p.eye;
  if (front < 0) return [x, y, row[2] + front * (row[2] - row[3]), 0.795, 0.786, 0.78];
  const vis = ss(front * 2.1),
    { t, b, line, top, lower } = contour(p, x);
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
    const diff = abs(e.t) < 1 ? lid(p, x, sided, s) : tilt;
    const h = abs(y),
      fall = 1 - ss(h / 18.5);
    Y += diff * fall + raise * 3.7 * B(y - 19, 9) * B(eye, 18);
    const ball = dome(p, x, Y) + 1.06 + 0.27 * B(h - 0.87, 2.7) + 0.0197 * Y * Y * ss(h / 10);
    const pad = 1 - ss((Math.hypot(eye * 0.69, h * 0.75) - 6.4) / 14.82);
    z = lerp(z, ball, pad * ss((ax - 10) / 10));
    if (sided === 1) z -= 0.68 * B(h - 4.85, 1.53) * B(eye, 15) * (1 - blink);
    shade -= (0.39 * B(h, 3.65) + 0.22 * B(h - 4.8, 1.31) * (sided === 1) + 0.018 * B(y + 8, 5)) * B(eye, 18);
    red += 0.62 * B(eye, 22) * B(h, 9);
  }
  if (abs(m) < 32 && t < 1.72) {
    const up = m > 0 || (m === 0 && k > 0),
      rim = up ? top : lower;
    const near = ss((1.7 - t) / 0.7);
    Y +=
      line * near * B(m, 14) +
      smile * (2.79 * pow(min(t, 1), 1.83) * ss((1.7 - t) / 0.7) + 1.63 * B(t, 0.91)) * B(m, 15) +
      purse * 0.7 * B(m, 10);
    Y += Math.max(0, b) ** 0.74 * (up ? 1 : -1) * (smile * 0.116 + jaw * 3.92 + purse * 3.43) * B(m, 13);
    X += sign(x) * (smile * 2.19 * ss(t) - purse * 5.6 * t) * B(m, 20) * near;
    z += near * (-1.5 * smile * B(t - 1.47, 0.48) * B(m, 14) + purse * 7 * B(m, 14) * B(t, 0.81));
    if (b > 0) {
      const h = abs(m),
        v = h / (rim + 0.01);
      lip = ss((rim + 3.66 - h) / 6.55) * ss(b * 3.4);
      z += (up ? 2.85 : 3.79) * p.full * B(v - 0.48, 0.62) * pow(b, 0.71) - 0.87 * B(h, 1.39);
      shade -= 0.48 * B(h, 1.35) * b;
    }
    shade -= 0.295 * B(t - 0.965, 0.165) * B(m - 1.19, 2.1);
  }
  const fold = B(ax - 42, 15) * B(y + 22, 15);
  const asym = [0.014, -0.012, 0.011, -0.017][p.id];
  X *= 1 + asym * sign(x) * B(y + 19, 48) * vis;
  Y += Math.tanh(x / 18) * asym * 42 * B(y + 42, 24) * vis;
  Y += smile * 2.7 * fold;
  z += smile * 1.61 * fold;
  const amount = ss((-y - 21) / 52) * ss(front * 1.8);
  if (jaw) {
    const o = jaw * amount * 0.143,
      az = z + 8,
      ay = Y + 20;
    z = -8 + az * cos(o) + ay * sin(o);
    Y = -20 + ay * cos(o) - az * sin(o);
  }
  const q = y * (p.male ? 0.93 : 0.845);
  const nostril = B(ax - 7.7, 3.6) * B(q + 29.98 + 0.25 * (ax - 8), 1.17);
  shade -= 0.46 * nostril + 0.128 * B(q + 30, 3.5) * B(ax, 14) + 0.083 * B(m + 13, 5) * B(x, 20);
  shade *= 0.79 + 0.21 * ss(front * 1.7);
  shade *= 1 - 0.29 * ss((y - 24) / 35);
  red += 0.51 * fold + 0.48 * B(ax, 13) * B(q + 25, 9);
  const base = [shade, shade * (1 - 0.237 * red), shade * (1 - 0.186 * red)];
  const pigment = [
    [0.69, 0.311, 0.368],
    [0.63, 0.138, 0.155],
    [0.73, 0.382, 0.365],
    [0.79, 0.518, 0.46]
  ][p.id];
  return [X, Y, z, ...base.map((c, i) => lerp(c, pigment[i] * shade, lip * vis))];
}

// The lids and lips have two rims. Only their middle portion opens.
// Single skin sheet, with a sloping jaw, the floor of the mouth,
// then a soft arc through the throat to the fixed collar.
function jawStrip(p, a, s) {
  const cs = cos(a),
    sn = sin(a),
    f = max(0, cs),
    back = max(0, -cs),
    jaw = s.jaw || 0;
  const m = -p.lipY,
    r0 = p.ring(-m);
  const h0 = 62.3 + (p.chin - 63.1) * f ** 2.26 + 7.5 * back;
  const jawAt = v => {
    const h = lerp(m, h0, v);
    const w = lerp(r0[0], 45.19 - 3.45 * f * f, v) - 1.63 * f * sin(v * PI);
    const c = lerp(r0[2], -1.81, ss(v));
    const full = p.ring(-min(h, p.chin - 2.43))[1];
    const F = lerp(full, 62.1, ss((v - 0.84) / 0.207));
    const R = lerp(r0[3], -64.57, v * (1.47 - 0.47 * v));
    const skin = skinPoint(p, a, -h, -1, [w, F, c, R], s);
    // A broad value transition below the gonion follows the angle of the jaw.
    for (let j = 3; j < 6; j++) skin[j] = lerp(skin[j], 0.828 - 0.04 * f - 0.009 * (j - 3), ss(v) * 0.74);

    return skin;
  };
  const neck = (depth, k) => {
    const [x, y, z] = p.neck(a, depth),
      weight = 1 - ss((depth - 100) / 50);
    const tuck = 10 * ss((depth - 184) / 7);
    const shade = 0.093 + 0.157 * weight + 0.13 * B(depth - 145, 19) * B(abs(a) - 1.12, 0.42);
    return [
      x * (1 - 0.111 * weight) - sn * tuck,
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
        lerp(sideD, apexD + ((p.chin - 94) * (118 - apexD)) / (118 - 95.57), f ** 2.42) +
        back * 6.2 * (1 - ss((sideD - 65) / 35));
    const tendon = 1.7 * B(abs(a) - (1.45 - 0.01 * (d - 67)), 0.28);
    const shade = 0.15 + dark * (0.075 + 0.56 * f) - 0.03 * tendon;
    return [
      (w + tendon) * sn,
      -d - open * jaw * (0.32 + 0.68 * f),
      z - 0.47 * open * jaw * f,
      1 - shade,
      1 - shade * 1.078,
      1 - shade * 1.11
    ];
  };
  const lower = [
    jawAt(0.924),
    jawAt(1),
    floor(40.2, 69.5, 95.57, -5.8, 51.11, -62.76, 0.26, 8.59),
    floor(36.7, 76.3, 97.55, -11.8, 41.36, -61.41, 0.391, 7.26),
    floor(34.8, 85.2, 101.75, -15.6, 33.65, -60.77, 0.446, 5.9),
    floor(34.4, 99.8, 109.9, -17.8, 28.26, -61.75, 0.317, 3.4),
    neck(124),
    neck(134),
    neck(144),
    neck(154),
    neck(164),
    neck(172),
    neck(179),
    neck(184),
    neck(187),
    neck(191)
  ];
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
    const radius = 3.91 + side * 5.34;
    const next = [0, 0, 0, 0, 0, 0];
    let total = 0;
    for (let j = 1; j < n - 1; j++) {
      const d = distances[i] - distances[j];
      if (abs(d) > 3.2 * radius) continue;
      const weight = exp(-0.5 * (d / radius) ** 2) * (distances[j + 1] - distances[j - 1]);
      total += weight;
      for (let c = 0; c < 6; c++) next[c] += weight * row[j][c];
    }
    return next.map((value, c) => lerp(p[c], value / total, mix));
  });
}
function skin(g, p, s) {
  const m = { ...g.mat(p.skin, 0.67), tag: 'skin' };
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
    g.grid(g.mat(0x551c21, 0.86), lipAngles.length - 1, 4, (u, v) => {
      const a = lipAngles[Math.round(u * (lipAngles.length - 1))];
      const [x, y, z] = skinPoint(p, a, p.lipY, k, lipRow, s);
      return [x * (1 + 0.14 * v), y + k * 1.4 * v, z - 0.04 - v * (17 + 10 * (s.jaw || 0))];
    });
  }
  // Duplicate the lip and eye rows without stitching edges across an opening.
  const strips = angles.map(a => jawStrip(p, a, s));
  const count = 30 + 14 * 3;
  const iLip = rows.indexOf(p.lipY) + 1,
    iEye = rows.indexOf(0);
  const profiles = angles.map((angle, j) => {
    const strip = Array.from({ length: count + 1 }, (_, k) => strips[j](count - k));
    const top = rows.slice(iLip, iEye + 1).map((y, k) => skinPoint(p, angle, y, k === 0 ? 1 : -1, rings[iLip + k], s));
    const curve = fairProfile([...strip, ...top.slice(1)], angle);
    return { curve, lip: abs(sin(angle) * lipRow[0]) > p.lip || cos(angle) < 0 ? curve[count] : top[0] };
  });
  g.grid(m, n, count, (u, v) => profiles[Math.round(n * u)].curve[Math.round(count * v)]);
  g.grid(m, n, iEye - iLip, (u, v) => {
    const row = profiles[Math.round(n * u)];
    return v === 0 ? row.lip : row.curve[count + Math.round(v * (iEye - iLip))];
  });
  g.grid(m, n, l - iEye - 1, (u, v) => {
    const i = iEye + 1 + Math.round(v * (l - iEye - 1));
    return skinPoint(p, angles[Math.round(n * u)], rows[i], 1, rings[i], s);
  });
}
function eyes(g, p, s) {
  const iris = { ...g.mat(0xffffff, 0.36), tag: 'eye', eye: p.eye },
    lash = g.mat(p.id === 3 ? 0x211a18 : 0x1c0d14, 0.64);
  const brow = g.mat(p.male ? 0x20171a : 0x4d3030, 0.76),
    glow = g.mat(0xfff4da, 0.12, 0, 0.6);
  for (const side of [-1, 1]) {
    const xAt = t => side * (p.eye + t * p.span) * (1 + side * [0.014, -0.012, 0.011, -0.017][p.id] * 0.86);
    // Smooth corneal caps stay put behind moving eyelids. Iris, pupil, limbal ring and wet highlights are procedural.
    g.grid(iris, 54, 23, (u, v) => {
      const t = side * (u * 2 - 1),
        x = xAt(t),
        h = eyeAt(p, x),
        y = lerp(h.lower - 0.42, h.upper + 1.05, v);

      const rim = clamp(0.94 - 0.43 * abs(t) ** 2 - 0.57 * B(y - h.upper, 4.52) - 0.11 * B(y - h.lower, 1.6));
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
      u => (p.male ? 0.79 : 1.32) * (0.02 + 0.97 * pow(sin(PI * u), 0.57)) * (0.43 + u * 1.22),
      0.64
    );
    const lower = u => {
      const x = xAt(u * 2 - 1),
        y = lid(p, x, -1, s);
      return [x, y, dome(p, x, y) + 1.39];
    };
    g.strand(g.mat(0x7a4236), 56, lower, u => 0.24 * pow(sin(PI * u), 0.66), 0.75);
    const root = g.mat(0x35171e, 0.72),
      fringe = g.mat(0x3a171a, 0.74);
    for (let k = 0; k < 44; k++) {
      const u = 0.084 + k * 0.02087 + 0.006 * sin(k * 5),
        [x, y, z] = upper(u);
      const r = (0.41 + 0.71 * u) * (0.84 + 0.2 * sin(k * 3.43));
      g.strand(
        k % 3 === 1 ? root : lash,
        5,
        t => [
          x + side * r * (u - 0.19) * 4.72 * t,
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
      const r = pow(sin(PI * u), 0.44) * (0.79 + 0.22 * sin(k * 5.71));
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
      t => [ox + side * t * 5, oy + 2.6 * t * t - 1.1 * t, oz - 4 * t],
      t => 1.05 * (1 - t) ** 0.91,
      0.44,
      5
    );
    // Individual brush tapers along a curved supraorbital ridge.
    const row = (u, v) => {
      const x = side * lerp(p.eye - p.span - 1.68, p.eye + p.span + 8, u);
      const thick =
        (2.6 - 1.12 * u) *
        p.brow *
        (1 - (p.id === 3 && side === -1 ? 0.97 * B(u - 0.66, 0.036) : 0)) *
        (0.12 + 0.88 * pow(sin(PI * u ** 0.82), 0.6));
      const y =
        side * [0.22, -0.41, -0.26, 0.36][p.id] +
        [15.15, 14.8, 14.1, 10.5][p.id] +
        [5.7, 8.85, 6.87, 10.2][p.id] * u +
        [2.1, 2.2, 1.9, 0.64][p.id] * sin(PI * u) -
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
        surface = skinPoint(p, a, sy, 1, ring, s);
        sy += y - surface[1];
      }
      return [surface[0], y, surface[2] + 0.51 + 0.41 * (1 - v * v)];
    };
    g.grid(brow, 46, 6, (u, v) => row(u, 1.4 * v - 0.7));
    for (let i = 0; i < 77; i++) {
      const t = i / 82,
        dy = (i % 5) * 0.24 - 0.94;
      g.strand(
        brow,
        3,
        k => {
          const [x, y, z] = row(t + k * 0.058, dy + (0.56 - 0.35 * t) * k);
          return [x, y, z + 0.1];
        },
        u => 0.104 * (1 - u * 0.93),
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
  const cavity = g.mat(0x391421, 0.85),
    bone = g.mat(0xd6b5a3, 0.55);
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
          (lower ? -11 - 12 * jaw : 0.13 - 4.84 * jaw - 0.2 * smile) +
          r * r * 1.53 +
          0.14 * cos((PI * x) / 3.8) +
          6.3 * v,
        depth(x) + 2.06 - (lower ? 3 + 7 * jaw : 0)
      ];
    });
  }
  g.grid(g.mat(0x933e44), 30, 9, (u, v) => {
    const x = (u - 0.5) * 27;
    return [x, p.lipY - 4.7 - jaw * 5 - v * 5.8, depth(x) - 0.45 - jaw * 7];
  });
}
export function features(g, p, s) {
  skin(g, p, s);
  eyes(g, p, s);
  mouth(g, p, s);
}
// The two pinnae are continuous variable-section shells. The helix rolls into
// the upper root. Cavum, crura and tragus share the same skin as the lobule.
export function ears(g, p) {
  const skin = g.mat(p.skin, 0.72),
    gold = g.mat(0xe8b460, 0.31, 0.65),
    jade = g.mat(0x62beaf, 0.23, 0.13);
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
    const top = p.earY + 0.44 * side;
    const sample = (a, t) => {
      const r = curve(rows, t, 1),
        e = curve(rows, t, 2),
        depth = curve(rows, t, 3);
      const y = top + t,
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
        2.45 * helix -
        0.99 * groove +
        1.94 * ridge +
        2.23 * crus -
        2.16 * bowl -
        1.18 * nook +
        2.73 * tragus +
        1.42 * tail;
      const lobule = B(v + 0.81, 0.234);
      const lateral =
        root +
        depth * 0.44 +
        depth * 0.73 * c -
        u * 3.46 +
        face * rim +
        lobule * 1.22 -
        1.1 -
        4.6 * ss((u - 0.63) / 0.37);
      const shade =
        1 -
        0.18 * groove -
        0.24 * bowl -
        0.36 * nook -
        0.07 * lobule -
        0.11 * ss((u - 0.41) / 0.33) -
        0.12 * (1 - face);
      return [side * lateral, y, z, shade, shade * (0.865 - 0.21 * bowl), shade * (0.794 - 0.15 * bowl)];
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
