// SPDX-License-Identifier: Apache-2.0
// Garments on a shared neck and shoulder loft, expressed in millimetres.
const { sin, cos, PI, abs, min, max, exp, sqrt, asin } = Math;
const cl = x => min(1, max(0, x));
const smooth = x => cl(x) ** 2 * (3 - 2 * cl(x));
const fade = (from, to, x) => smooth((x - from) / (to - from));
const bell = t => exp(-t * t);
const tau = 2 * PI;

// Neck, trapezius, shoulder and upper torso. Each row gives the depth
// below the eyes, half width, half thickness and forward offset of a section.
const sections = [
  [30, 47, 51, -11],
  [63, 44, 51, -12],
  [97, 40, 49, -14],
  [127, 38.5, 45, -17],
  [145, 40, 45, -20],
  [158, 44, 47, -22],
  [171, 55, 53, -22],
  [183, 73, 61, -20],
  [197, 96, 72, -17],
  [211, 120, 81, -14],
  [227, 138, 90, -11],
  [250, 151, 96, -10],
  [278, 155, 99, -8],
  [318, 151, 103, -4],
  [368, 153, 108, 4],
  [403, 153, 110, 7],
  [443, 147, 105, 7],
  [486, 137, 96, 4],
  [543, 129, 91, 8],
  [586, 134, 98, 6],
  [640, 146, 110, 1],
  [695, 153, 121, -3]
];
function shape(y, c) {
  const s = sections;
  let i = 0;
  while (i < s.length - 2 && y > s[i + 1][0]) i++;
  const a = s[max(0, i - 1)],
    b = s[i],
    d = s[i + 1],
    e = s[min(i + 2, s.length - 1)];
  const h = d[0] - b[0],
    t = cl((y - b[0]) / h);
  return (
    b[c] +
    (d[c] - b[c]) * smooth(t) +
    t * (1 - t) * h * (((1 - t) * (d[c] - a[c])) / (d[0] - a[0]) - (t * (e[c] - b[c])) / (e[0] - b[0]))
  );
}

const fabrics = [
  // Ground, lining, lapel, binding, thread, glint, inset.
  [0x326b68, 0xe5e1ce, 0x82a794, 0x1a4947, 0xc9a56b, 0xf1e0b5, 0x266e5d],
  [0x802130, 0xa33e3c, 0x521f28, 0x321824, 0xe2a347, 0xffdb87, 0xb11324],
  [0x2e5265, 0xe0ddcc, 0x779393, 0x18384b, 0x9fbec8, 0xf4d797, 0x187e79],
  [0x191e26, 0x6a2a21, 0x60432e, 0x253338, 0xb08345, 0xffcc72, 0x742125]
];

export function robes(g, p) {
  const { grid, strand, surface } = g,
    { id } = p;
  // Silk runs from the ground through the last silk layer of each cut.
  // The second cut has a plain binding, the fourth uses no silk.
  const silkLayers = [4, 3, 4, 0][id];
  const [cloth, lining, lapel, binding, gold, light, jewel] = fabrics[id].map((c, i) =>
    i === 4 || i === 5
      ? surface('standard', c, 0.33, 0.57)
      : i === 6
        ? surface('standard', c, 0.19, 0.09)
        : surface(
            i < silkLayers ? 'silk' : 'standard',
            c,
            id === 3 ? [0.64, 0.86, 0.49, 0.45][i] : 0.75,
            id === 3 ? [0.24, 0, 0.63, 0.69][i] : 0
          )
  );
  const skin = surface('skin', p.skin, 0.67);
  const broad = [0.037, 0.043, 0.15, 0.246][id];
  const scale = [1, 0.99, 1.08, 1.064][id];
  const cross = id === 0 || id === 2;

  function contour(d) {
    d += [15, 9, 19, 14][id] * fade(84, 170, d);
    const j = fade(142, 225, d);
    const blend = p.longCoat ? 1 - fade(265, 381, d) : 1;
    const ribs = p.male ? fade(208, 294, d) * (1 - fade(348, 650, d)) : 0;
    return [
      shape(d, 1) * (1 + 0.112 * ribs + blend * (broad * (1 - j) + (scale - 1) * j)),
      shape(d, 2) * (1 + 0.067 * ribs + blend * 0.82 * broad),
      shape(d, 3)
    ];
  }
  // The sternocleidomastoids run from behind the ears to the clavicles.
  // Keep their relief low under the jaw, even in the broadest character.
  function neck(a, d) {
    const [w, r, z] = contour(d);
    const h = fade(50, 105, d) * (1 - fade(139, 176, d));
    const k = abs(a),
      muscle = bell((k - 1.53 + 0.0138 * (d - 55)) / 0.221);
    const larynx = bell((d - 132) / 11) * bell(k / 0.23);
    const x = sin(a),
      f = cos(a);
    const tendon = (p.male ? 2.53 : 2.04) * h * muscle;
    const hollow = bell(k / 0.28) * bell((d - 158) / 12);
    const ridge = (1.74 * bell((d - 157 + 12 * k) / 5) - 0.91 * bell((d - 148 + 7 * k) / 5)) * sin(min(PI, k * 2.52));
    return [
      x * (w + tendon + (p.male ? 4.2 : 0) * fade(80, 113, d) * (1 - fade(134, 166, d))),
      -d,
      z + f * (r + tendon + ridge - 4.1 * hollow) + (p.male ? 1.64 : 0.9) * larynx
    ];
  }
  p.neck = neck;
  // A few millimetres of thickness allow even the close collar to clear the neck.
  const room = [4.6, 6.6, 6.8, 8][id];
  function clothPoint(a, d, h = 0) {
    const [w, r, z] = contour(d);
    const j = fade(141, 211, d);
    const gathered = abs(a) + 0.0019 * (d - 191) + 0.07 * sin(a * 4 + d * 0.01);
    const folds =
      (1.5 * sin(10 * gathered + 0.06 * sin(d * 0.077)) +
        0.63 * sin(18 * gathered - 0.004 * d) +
        0.46 * sin(25 * gathered + d * 0.017) +
        2.5 * bell((gathered - 0.64) / 0.09) -
        3 * bell((gathered - 0.76) / 0.08) +
        2.2 * bell((gathered - 1.34) / 0.13) -
        3.7 * bell((gathered - 1.54) / 0.08)) *
      (id === 3 ? 0.25 : 1.48) *
      j;
    let dr = room + folds + h;
    if (id === 0) {
      // Shoulder folds radiate from the collar. They ease out below the
      // clavicles and gather again just in front of the sleeve seam.
      const k = abs(a) + 0.046 * sin(a + 0.013 * d) - 0.0013 * (d - 197);
      const fall = fade(149, 201, d);
      const ridge =
        2.6 * bell((k - 0.54) / 0.13) -
        2.1 * bell((k - 0.64) / 0.069) +
        1.4 * bell((k - 0.73) / 0.06) -
        2.6 * bell((k - 0.84) / 0.084) +
        3.3 * bell((k - 1.21) / 0.124) -
        3.95 * bell((k - 1.35) / 0.102) +
        1.7 * bell((k - 1.56) / 0.097) -
        3 * bell((k - 1.68) / 0.068);
      dr = room + h + (0.38 * folds + fall * (ridge + 0.45 * sin(a * 12 - 0.009 * d)));
    }
    // The wrap bridges the rib cage instead of following each contour.
    // Folds slacken over the sternum and gather at the cinched waist.
    const tension = fade(176, 285, d) * (1 - fade(460, 560, d));
    dr = room + h + (dr - room - h) * (0.51 - 0.39 * tension);
    // Bias creases towards the fastening side, never across the full chest.
    const cinch = bell((d - 505 + sin(a) * 64) / 113);
    dr += cinch * (1.5 * sin(0.058 * d - 4.2 * a) + 0.56 * sin(0.091 * d - 7.3 * a));
    const f = cos(a);
    if (p.longCoat && !p.male) {
      // Fit the outer cloth under the arm and over the ribs. Blend out
      // above the waistband and leave the neck and head anchors untouched.
      const upper = fade(155, 236, d) * (1 - fade(430, 540, d));
      const width =
        w +
        dr -
        12 * bell((d - 288) / 55) +
        2.2 * bell((d - 352) / 51) -
        5 * bell((d - 438) / 79) -
        7 * bell((d - 526) / 97) * (1 - fade(522, 619, d));
      const x = width * sin(a);
      const side = abs(x);
      const arch = d - 218 + 0.148 * side;
      const shoulder = fade(149, 203, d) * (1 - fade(228, 323, d));
      const lift = shoulder * (16 - 11 * fade(87, 160, side)) * fade(23, 74, side);
      // A slight ridge below the standing collar, then a gentle hollow.
      const ridge =
        (3.1 * bell(arch / 16) - 2.7 * bell((arch - 27) / 21)) * fade(10, 46, side) * (1 - fade(117, 154, side));
      const line = d - (id === 0 ? 347 : 348) + 36 * ((side - 68) / 65) ** 2;
      const span = line < 0 ? 94 : 72;
      const underarm = 1 - fade(94, 151, side);
      const bridge = 0.18 + 0.82 * (bell((x - 72) / 49) + bell((x + 72) / 49));
      // Carry the increase outwards in the cloth, with a soft transition to the sternum.
      const fit = p.frontEase || 0;
      const front =
        (id === 0 ? 53 : 50) * bell(line / span) * bridge * underarm +
        fit * 21 * bell((d - 341) / (d < 341 ? 89 : 82)) * (0.21 + 0.79 * bell((side - 63) / 61)) * underarm;
      const ease = 6 * bell((d - 448) / 58);
      const crease = side - 79 + (d - 417) * 0.21;
      const drape = (2.6 * bell(crease / 14) - 2.2 * bell((crease - 16) / 9)) * bell((d - 471) / 79);
      const relief =
        f > 0
          ? (front + ridge - ease + drape - 6 * bell((d - 280) / 59) + 5.5 * bell((d - 378) / 91) * bell(x / 35)) * f
          : 0;
      const back = 9 * bell((d - 515) / 84) * max(0, -f) ** 2;
      return [x, -d + lift, z + (r + dr - 4 * upper) * f + relief + back];
    }
    const x = (w + dr) * sin(a);
    const chest = p.male ? 9 * bell((d - 320) / 76) : 18 * bell((d - 367) / 79);
    const rise = chest * max(0, f) * (0.3 + 0.84 * (bell((x - 65) / 51) + bell((x + 65) / 51)));
    const hollow = 9 * bell((d - 515) / 84) * max(0, -f) ** 2;
    return [x, -d, z + (r + dr) * f + rise + hollow];
  }
  function tube(m, n, fn, r, k = 5) {
    strand(m, n, fn, t => (typeof r === 'number' ? r : r(t)), 1, k);
  }
  function bead(m, [x, y, z], w, h = w, b = w) {
    grid(m, id === 3 ? 8 : 10, id === 3 ? 4 : 6, (u, v) => {
      const t = tau * u,
        f = (v - 0.5) * PI;
      return [x + w * cos(f) * sin(t), y + h * sin(f), z + b * cos(f) * cos(t)];
    });
  }
  // Wrap collars solve the intersection of a sloping edge with every section
  // of the loft. The front seam stays diagonal across the slope of the shoulder.
  const deep = id === 0 ? 180 : 167;
  const slope = id === 0 ? 0.93 : 0.79;
  function level(a, b = 0) {
    if (!cross) {
      return id === 1
        ? 128 + 11 * cos(a) + 14 * max(0, cos(a)) ** 6 + b
        : 134 + 18 * cos(a) + 14 * max(0, cos(a)) ** 5 + b;
    }
    let lo = 106,
      hi = deep + b;
    for (let j = 0; j < 14; j++) {
      const d = (lo + hi) / 2;
      const gap = d + slope * abs(clothPoint(min(abs(a), PI / 2), d)[0]) - deep - b;
      if (gap < 0) lo = d;
      else hi = d;
    }
    return (lo + hi) / 2 - 10 * min(0, cos(a)) ** 2;
  }
  const rings = id === 3 ? 84 : id === 0 ? 160 : 112;
  const y0 = Array.from({ length: rings + 1 }, (_, i) => level((tau * i) / rings - PI));
  grid(cloth, rings, p.longCoat ? 78 : id === 3 ? 19 : id === 0 ? 35 : 24, (u, v) => {
    const d = y0[Math.round(u * rings)];
    const a = tau * u - PI;
    const y = d + ((p.longCoat ? 678 : 362) - d) * (1 - v),
      pt = clothPoint(a, y);
    if (id === 0) {
      const k = abs(a) + 0.046 * sin(a + 0.013 * y) - 0.0013 * (y - 197);
      const valleys =
        bell((k - 0.64) / 0.071) + bell((k - 0.84) / 0.08) + bell((k - 1.35) / 0.091) + bell((k - 1.68) / 0.069);
      const shade = 0.057 * valleys * fade(150, 206, y) + 0.18 * (1 - fade(d, d + 31, y));
      const tint = 0.946 + 0.012 * sin(27 * a + y * 0.017) - shade;
      pt.push(tint * 0.99, tint, tint + 0.013);
    }
    return pt;
  });
  grid(lining, rings, 3, (u, t) => {
    const a = tau * u - PI,
      d = y0[Math.round(u * rings)],
      outer = clothPoint(a, d, 1.1),
      inner = neck(a, d + 2);
    return inner.map((x, i) => x + (outer[i] - x) * t + (i === 1 ? 1.5 * sin(t * PI) : 0));
  });
  // Underlay the right collar first. Its continuation runs under the outer lapel.
  const arc = (s, t, b, h) => {
    const a = s * (1 - t) * PI;
    if (t <= 1 || !cross) return clothPoint(a, level(a, b), h);
    if (p.longCoat) {
      // One continuous wrap. Turn it under the sash, rather than
      // terminating at the armhole or adding a second vertical edge.
      const f = (t - 1) / 0.75;
      const d = deep + b + (655 - deep) * f;
      const a = 1.16 * (1 - Math.exp(-2.56 * f)) + 0.11 * f;
      return clothPoint(-s * a, d, h);
    }
    const x = (t - 1) * 286;
    const d = deep + b + x * slope;
    const half = clothPoint(PI / 2, d)[0];
    return clothPoint(-s * asin(min(1, x / half)), d, h);
  };
  const edge = (s, t, b, h) => arc(s, t, b, h + (s > 0 && cross ? 3.7 * fade(0.76, 1, t) : 0));
  function stripe(m, s, start, end, h, nu = 58, nv = 3) {
    if (id === 3) {
      nu = 40;
    }
    const limit = cross ? (s === 1 ? (p.longCoat ? 1.75 : 1.39) : 1) : 1;
    if (p.longCoat && cross && s === 1) nu = Math.ceil(nu * 1.9);
    grid(m, nu, nv, (u, v) => {
      const t = (s === 1 ? u : 1 - u) * limit,
        b = start + (end - start) * v;
      return edge(s, t, b, h + (m === lapel ? 1.2 : 0.68) * sin(PI * v));
    });
  }
  for (const s of [-1, 1]) {
    if (id === 0) {
      stripe(lining, s, 0, 46, 2.3, 92, 6);
      stripe(binding, s, 8, 45, 4.36, 88, 5);
      stripe(lapel, s, 13.5, 39.2, 6.1, 100, 7);
      stripe(gold, s, 14.2, 15.35, 7.1, 104, 2);
      stripe(gold, s, 36.6, 37.65, 7.1, 104, 2);
      // A narrow turned edge catches light on the outer fold.
      stripe(binding, s, 39.3, 42.2, 5.6, 96, 2);
    } else if (cross) {
      const hem = 58;
      stripe(lining, s, 0, hem + 2, 2.4, 72, 6);
      stripe(binding, s, 9, hem + 1, 4.7, 72, 5);
      stripe(lapel, s, 14, hem - 6, 7.1, 72, 6);
      stripe(gold, s, 14, 15.9, 8.15);
      stripe(binding, s, hem - 11, hem - 9.4, 8.23);
    } else if (id === 3) {
      // Follow the full shoulder curvature in the large dark collar. Restrict
      // the red underbinding to its own rim instead of carrying it under all plates.
      stripe(lining, s, -0.6, 8, 2.55, 40, 3);
      stripe(lapel, s, 6, 10.6, 4.1, 40, 2);
      stripe(binding, s, 9.5, 45.2, 6.1, 40, 12);
      stripe(gold, s, 7.4, 10.7, 6.4, 40, 2);
      stripe(gold, s, 43, 47.7, 5.95, 40, 2);
      stripe(lapel, s, 47.3, 51, 4.23, 40, 2);
    } else {
      const hem = 31;
      stripe(lining, s, -0.7, hem + 3, 1.27);
      stripe(lapel, s, 5, hem, 2.35, 58, 5);
      stripe(binding, s, 9, hem - 6, 4.4, 62, 5);
      stripe(gold, s, 4, 6, 3.75);
      stripe(gold, s, hem - 4, hem - 1, 3.86);
      stripe(light, s, hem - 10, hem - 8.8, 5.6);
    }
  }
  // Applied leaf, tapering to a point at both ends. No bitmap embroidery.
  function leaf(m, fn, length, width) {
    grid(m, 9, 3, (u, v) => fn(u * length, (v - 0.5) * width * sin(u * PI)));
  }
  if (cross) {
    for (const s of [-1, 1]) {
      if (id === 0) {
        // A single meandering vine in couched gold thread. Paired buds
        // terminate before the overlapping tie so that no leaf crosses it.
        const stitch = (t, q) => edge(s, t, 25.5 + q + 2.65 * sin(31 * t), 7.95);
        tube(
          gold,
          56,
          t => stitch(0.48 + 0.51 * t, 0),
          t => 0.38 + 0.1 * sin(PI * t),
          5
        );
        for (let i = 0; i < 7; i++) {
          const at = 0.54 + i * 0.064,
            sign = i % 2 === 0 ? -1 : 1;
          leaf(gold, (q, k) => stitch(at + q, sign * (q * 129 + k)), 0.039, 2.95);
          leaf(gold, (q, k) => stitch(at + q * 0.9, -sign * (q * 103 + k)), 0.033, 2.37);
        }
        if (s === 1) tube(gold, 24, t => stitch(0.99 + 0.74 * t, 0.0), 0.45);
        // An unpatterned secondary silk panel folds over the shoulder. The
        // root tucks inside the diagonal lapel, the edge turns into the back.
        const drape = surface('silk', 0x416c61, 0.72);
        const silk = (u, v, h = 0) => {
          const a = s * (0.3 + 2.34 * u),
            top = level(a, 24);
          const open = fade(0.3, 0.93, abs(a)) * (1 - fade(2.15, 2.64, abs(a)));
          const d = top + 19 * v + (28 + 11 * bell((u - 0.37) / 0.23)) * open;
          const crest = 1.3 + 1.4 * sin(PI * v) + 0.68 * sin(2 * PI * v + 0.7);
          const fold = clothPoint(a, d, open * (crest + 1.31 + h) + 1);
          fold[1] += open * 0.96 * sin(PI * v);
          return fold;
        };
        grid(drape, 64, 8, (u, v) => {
          const q = silk(s > 0 ? 1 - u : u, v);
          const lum = 0.85 + 0.09 * sin(PI * v) + 0.062 * sin(2 * PI * v + 0.7) + 0.013 * sin(PI * 19 * u);
          return [...q, lum, lum, lum + 0.01];
        });
        tube(
          binding,
          59,
          u => silk(u, 0.923, 0.44),
          u => 0.79 * fade(0.015, 0.2, u) * (1 - fade(0.81, 0.99, u)),
          5
        );
      } else {
        // A plain, doubled band of unbleached silk.
        stripe(lining, s, 18, 34, 9.24, 68, 4);
        stripe(binding, s, 36, 37.9, 9.15, 68, 2);
      }
    }
    const tip = edge(1, 1.023, id === 0 ? 25 : 29, 12);
    const size = id === 0 ? 0.78 : 1;
    bead(gold, tip, 7 * size, 8 * size, 4 * size);
    const stone = [tip[0], tip[1], tip[2] + 2.7];
    bead(jewel, stone, 5.1 * size, 6 * size, 3 * size);
    if (id === 0) {
      tube(gold, 6, t => [stone[0], stone[1] - 18 * t, stone[2] + 2 + 6 * t], 0.64);
      bead(light, [stone[0], stone[1] - 18, stone[2] + 8], 2.66, 4.25, 2.66);
    }
  } else {
    // A one-sided placket and two knotted frogs.
    const clasp = id === 1 ? 165 : 191;
    const band = (x, d, h) => {
      const half = clothPoint(PI / 2, d)[0];
      return clothPoint(asin(x / half), d, h);
    };
    if (id === 1)
      grid(lapel, 5, 22, (u, v) => band((u - 0.5) * 23 + 48 * fade(179, 269, 292 - 112 * v), 292 - 112 * v, 3.16));
    for (const s of [-1, 1]) {
      if (id === 1) tube(gold, 18, t => band(11.5 * s + 48 * fade(179, 269, 180 + 110 * t), 180 + 110 * t, 3.84), 0.97);
      if (id === 1)
        for (const b of [clasp, clasp + 42]) {
          tube(
            gold,
            13,
            t => band(s * (2 + 21 * sin(PI * t)) + 48 * fade(179, 269, b), b + 4 * sin(tau * t), b === clasp ? 6.3 : 5),
            1.28
          );
        }
    }
    if (id === 1)
      for (const b of [clasp, clasp + 42]) {
        const q = band(48 * fade(179, 269, b), b, 7);
        bead(gold, q, 6, 5, 4.8);
        bead(jewel, [q[0], q[1], q[2] + 3.9], 3, 2.9, 1.8);
      }
  }

  if (id === 3) {
    // Bronze pauldrons. The field wraps around the deltoid, the rolled edge
    // turns back into it. A dark return lip bridges each lifted plate to the next one.
    for (const s of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const plate = (u, v, h = 0) => {
          const a = (u - 0.5) * PI * 0.95,
            q = cos(a),
            edge = 1 - q;
          const x = 59 + 120 * q + 9 * j + 12 * v + h * q;
          const y = -(153 + 29 * j + 36 * v + edge * 73 + 7 * sin(2 * a) ** 2 - 4 * sin(PI * v));
          const lift = [2.7, 7.1, 7.6][j] * bell((abs(u - 0.5) - 0.3) / 0.155);
          const z = -10 - sin(a) * (98 + 11 * j + 14 * v + h - 14 * edge ** 4 + lift);
          return [s * x, y, z];
        };
        grid(j === 0 ? lapel : binding, 30, 6, (u, v) => plate(s === 1 ? 1 - u : u, v));
        grid(lapel, 30, 1, (u, v) => plate(u, 1, -8 * v));
        for (const t of [0.04, 0.88]) tube(gold, 25, u => plate(u, t, 1.1), t < 0.1 ? 2.6 : 1.62);
        tube(binding, 24, u => plate(u, 0.22, 1.5), 2, 4);
        for (const u of [0.245, 0.371, 0.498, 0.624, 0.751]) {
          const [x, y, z] = plate(u, 0.54, 0.86);
          bead(gold, [x, y, z], 2.7, 2.7, 2.7);
        }
        if (j === 0)
          grid(binding, 30, 5, (u, v) => {
            const a = s * (0.65 + 1.86 * u);
            const outer = plate(u, 0),
              inner = clothPoint(a, 169 + 44 * (1 - sin(PI * u)), -5);
            return outer.map((x, i) => x * v + inner[i] * (1 - v) + (i === 1 ? 4 * sin(v * PI) : 0));
          });
      }
      // Lacing across the cuirass, with a scalloped throat-guard above it.
      for (let i = 0; i < 2; i++) {
        tube(gold, 22, t => clothPoint(s * (0.038 + 0.73 * t), 215 + 7 * i + 14 * t - 4 * sin(PI * t), 4.4), 1.28);
      }
      // Continuous rolled trim round the gorget, tangent at the back and centre.
      tube(gold, 80, u => edge(s, u, 27.4 + 2.85 * cos(u * 9 * PI), 8.6), 1.31);
    }
    const front = (x, d, z = 0) => {
      const half = clothPoint(PI / 2, d)[0];
      return clothPoint(asin(x / half), d, z);
    };
    // A small gilt bronze boss over the lacing.
    for (const [m, r, z] of [
      [gold, 16, 8.3],
      [binding, 13.2, 10],
      [gold, 8.7, 12],
      [jewel, 5.1, 14]
    ]) {
      grid(m, 20, 3, (u, v) => front(r * v * cos(tau * u), 211 + r * v * sin(tau * u), z + 1.8 * (1 - v)));
    }
  }
  if (id === 1) {
    for (const s of [-1, 1]) {
      // Two long embroidered borders are anchored beneath the same clasp.
      const vine = (u, q = 0) => {
        const d = 207 + 13 * sin(PI * 1.6 * u) - 16 * u - 31 * u ** 4 + q;
        const a = 0.046 * (1 - u) + s * (1.47 * u);
        return clothPoint(a, d, 3.24);
      };
      grid(lapel, 58, 3, (u, v) => vine(s < 0 ? u : 1 - u, v * 6));
      for (const k of [0.34, 5.66])
        tube(
          gold,
          62,
          t => {
            const [x, y, z] = vine(t, k);
            return [x + 0.96 * s * sin(1.47 * t), y, z + 0.96 * cos(1.47 * t)];
          },
          t => 0.94 - 0.22 * t
        );
      for (let j = 0; j < 7; j++) {
        const a = 0.079 + 0.086 * j;
        leaf(gold, (q, r) => vine(a + q, 0.72 - q * 122 + r), 0.074, 3.1);
      }
    }
  }
}
