// SPDX-License-Identifier: Apache-2.0
// Four hand-drawn hair arrangements. All coordinates are in the head's frame (mm).
const { sin, cos, abs, exp, PI } = Math,
  T = 2 * PI;
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const bell = (x, c, w) => exp(-(((x - c) / w) ** 2));
const mix = (a, b, t) => a + t * (b - a);
function curve(rows) {
  return t => {
    const k = clamp(t) * (rows.length - 1),
      j = Math.min(rows.length - 2, Math.floor(k)),
      f = k - j;
    const A = rows[Math.max(j - 1, 0)],
      B = rows[j],
      C = rows[j + 1],
      D = rows[Math.min(j + 2, rows.length - 1)];
    return B.map(
      (b, i) =>
        b + 0.5 * f * (C[i] - A[i] + f * (2 * A[i] - 5 * b + 4 * C[i] - D[i] + f * (3 * (b - C[i]) + D[i] - A[i])))
    );
  };
}

export function hair(g, p) {
  const { id, w, h } = p,
    { strand, surface } = g;
  const dark = surface('hair', [0x211923, 0x21151b, 0x141825, 0x191719][id], 0.62);
  const lock = surface('hair', [0x30202b, 0x301f23, 0x1e2330, 0x272427][id], 0.59);
  // One material for all the hair. Keep the authored layers as vertex
  // colours; the directional lobes still use the skinned strand tangents.
  const linear = rgb => [16, 8, 0].map(n => (((rgb >> n) & 255) / 255) ** 2.2);
  const tint = linear([0x443442, 0x462e28, 0x30354a, 0x363031][id]);
  const rootTone = linear(dark.color),
    bodyTone = linear(lock.color);
  const silk = { ...surface('hair', 0xffffff, 0.64), tag: 'hair' };
  // Preserve the same intervals across both LODs. Thin flyaways sample
  // just one or two fibres instead of compressing an entire tile.
  let lockIndex = 0;
  function grid(m, nu, nv, fn) {
    if (m !== dark && m !== lock && m !== silk) return g.grid(m, nu, nv, fn);
    const factor = nu === 1 ? 0.008 : Math.min(1, nu * 0.013);
    const offset = ((0.61803398875 * ++lockIndex) % 1) * (1 - factor);
    const ink = m === dark ? rootTone : m === lock ? bodyTone : tint;
    const phase = lockIndex * 2.39996 + id;
    const tone = 1.13 + 0.16 * sin(phase);
    g.grid(
      silk,
      nu,
      nv,
      (u, v) => {
        // At a mathematical tip both sides coincide. Leave a microscopic
        // width there so a collapsed triangle cannot feed a zero normal
        // into the tangent reconstruction. Keep shared interior samples.
        const point = fn(u, v === 0 ? 0.0005 : v === 1 ? 0.9995 : v);
        if (point.length > 3) return point;
        const shading =
          nu === 1
            ? 0.7 + 0.52 * sin(PI * v) + 0.38 * v
            : (0.79 + 0.24 * sin(PI * u) + 0.14 * sin(12 * u + phase + v)) * (0.84 + 0.23 * ease(v / 0.31) + 0.1 * v);
        const c = tone * shading;
        return [...point, ink[0] * c, ink[1] * c, ink[2] * c];
      },
      factor,
      offset
    );
  }
  const gilt = surface('standard', 0xd3a355, 0.36, 0.58),
    pale = surface('standard', 0xffdfa2, 0.29, 0.48);
  const jade = surface('standard', [0x7ecbb7, 0xab2534, 0x537e86, 0x262329][id], 0.29, 0.15);
  const light = surface('standard', [0xe0f3e7, 0xe64138, 0x8fc6c0, 0x8f723c][id], 0.34, 0.13);
  const ball = (
    m,
    x,
    y,
    z,
    rx,
    ry = rx,
    rz = rx,
    n = id === 0 && rx < 2.5 ? 8 : 12,
    k = id === 0 && rx < 2.5 ? 6 : 8
  ) =>
    grid(m, n, k, (u, v) => [
      x + rx * sin(T * u) * sin(PI * v),
      y - ry * cos(PI * v),
      z + rz * cos(T * u) * sin(PI * v)
    ]);
  const tube = (m, coords, r, n = 20, flat = 1) =>
    strand(m, n, curve(coords), typeof r === 'number' ? () => r : r, flat, 6);

  // Thin clumps are tapered ribbons. A tube would put a grazing normal
  // through the centre of every subpixel strand in the distant view.
  function glimmer(m, n, trace, r) {
    grid(m, 1, n, (u, t) => {
      const [x, y, z] = trace(t),
        A = trace(clamp(t - 0.001)),
        B = trace(clamp(t + 0.001));
      const dx = B[0] - A[0],
        dy = B[1] - A[1],
        dz = B[2] - A[2];
      const i = (z - 6) * dy - y * dz,
        j = x * dz - (z - 6) * dx,
        k = y * dx - x * dy;
      const d = ((2 * u - 1) * r(t)) / (Math.hypot(i, j, k) || 1);
      return [x + d * i, y + d * j, z + d * k];
    });
  }
  // The edge is ordered by polar angle. Dip before the ear, then turn above its helix.
  const part = [0.21, 0.025, 0.32, 0.142][id];
  function edge(a) {
    const q = abs(a);
    const widow = [4, 8, 5, 7][id];
    return (
      [61, 65, 62, 57][id] -
      widow * bell(a, part, 0.137) +
      2.2 * sin(a * 5 + id) * bell(a, 0, 0.82) +
      1.1 * sin(a * 19) * bell(a, 0, 1) -
      (id === 3 ? 34 : 33) * ease((q - 0.43) / 0.72) -
      (id === 3 ? 24 : 22) * bell(q, 1.214, 0.112) +
      (id === 0 ? 6 : id === 3 ? -3 : -8.3) * bell(q, 1.56, 0.22) -
      (id === 3 ? 78 : 84) * ease((q - 1.62) / 0.75) -
      6 * bell(q, 2.45, 0.15) -
      2.4 * bell(q, 3.14, 0.09)
    );
  }
  function scalpLock(a, t, extra = 0) {
    const arc = sin(0.5 * PI * t),
      ang = a + sin(t * PI) * ([0.45, 0.2, 0.58, 0.22][id] * sin(a - part) + 0.02 * cos(a * 6));
    const y = mix(Math.max(-59, edge(a)), h, arc);
    const [x, b, z] = p.scalp(ang, Math.min(h - 0.001, y));
    const thick = [12, 9, 12, 10][id];
    const R =
      (thick + 1.3 * cos(13 * a + 2.2 * sin(PI * t)) + 0.7 * cos(29 * a + 0.7 * sin(PI * t)) + 0.26 * cos(51 * a)) *
      ease(t / 0.21);
    const d = R + extra + 0.82 - 3 * (1 - ease(t / 0.063));
    const k = Math.sqrt(Math.max(0, 1 - (y / h) ** 2));
    return [
      x + d * k * sin(ang),
      b + (thick + 1.8) * arc * arc + (0.38 * R + extra) * k * arc,
      z + d * k * cos(ang) - 4 * t
    ];
  }
  // Dense follicles darken toward the crown. Across the first few
  // millimetres, let the scalp show through the irregular spacing of roots.
  // Bend the sampling grid toward this edge on both detail levels.
  const skin = linear(p.skin),
    base = linear(dark.color);
  g.grid(silk, 168, 28, (u, v) => {
    const a = (u - 0.5) * T;
    const wave = 0.59 * sin(a * 43 + id) + 0.41 * sin(a * 27 + 0.7);
    const t = v * (0.22 + v * 0.78);
    const root =
      id === 3 || id === 1
        ? 1 - ease((t - 0.024 - 0.015 * wave) / (0.116 - 0.042 * ease((abs(a) - 0.65) / 0.81)))
        : 1 - ease((t - 0.019 - 0.013 * wave) / 0.085);
    const position = scalpLock(a, t, root * (0.93 + 0.45 * wave));
    const shine = 1.36 + 0.29 * cos(a * 17 + 1.9 * sin(t * 4)) + 0.222 * cos(a * 29);
    const colour = base.map((c, i) => mix(shine * c, skin[i], (id === 3 || id === 1 ? 0.79 : 0.57) * root * root));
    return [...position, ...colour];
  });
  // Comb in small groups. Their tails disappear into the knot, leaving
  // the edge clear of the grazing normals of a tube.
  for (let i = 0; i < 33; i++) {
    const phase = 2.39 * i + id;
    const a = ((i + 0.29 * sin(phase)) * T) / 33 - PI;
    if (id === 3 || id === 0) {
      // A lifted edge catches light next to a dark one, converging
      // again at the knot. Both ends are tucked under the cap.
      for (const j of [0, 1]) {
        grid(j ? lock : i % 3 ? dark : silk, 1, 20, (u, t) => {
          const fan = sin(t * PI),
            v = 0.082 + 0.032 * j + t * (0.68 + 0.105 * cos(phase + j));
          const width = (0.0058 + 0.0027 * sin(phase + j)) * fan ** 0.68;
          const angle = a + (0.03 + 0.05 * j) * sin(phase + 5 * t) + j * 0.039;
          const lift = (id === 0 ? 1.44 : 1.92) + 0.8 * cos(phase + 4 * t);
          return scalpLock(angle + (2 * u - 1) * width, v, lift * fan ** 0.6 - 0.47);
        });
      }
      continue;
    }
    grid(i % 6 === 2 ? silk : lock, 1, 20, (u, t) => {
      const falloff = sin(t * PI),
        v = 0.108 + t * (0.62 + 0.14 * cos(phase));
      const width = (0.006 + 0.003 * sin(phase)) * falloff;
      return scalpLock(a + 0.03 * sin(phase + 4 * t) + (2 * u - 1) * width, v, 0.15 + 0.76 * falloff);
    });
  }
  // A few short locks soften the turn behind the ear. Follow the fitted
  // skull at every sample, keeping the tips behind the ear.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const phase = 2.71 * i + id + side;
      const a = 1.76 + 0.078 * i + 0.018 * cos(phase);
      grid(id === 3 ? silk : i % 3 ? lock : dark, 2, 12, (u, t) => {
        const angle = a + (id === 3 ? 0.048 : 0.16) * t - 0.018 * sin(t * PI);
        const v = 0.11 - (0.105 + 0.008 * sin(phase)) * t;
        const width = (id === 3 ? 0.008 + 0.004 * sin(phase) : 0.011 + 0.007 * sin(phase)) * (1 - t * t);
        const lift = id === 3 ? 0.64 + 1.96 * t * t : 2.7 * ease((t - 0.41) / 0.42);
        const point = scalpLock(side * (angle + width * (2 * u - 1)), v, lift);
        if (id !== 3) return point;
        return [...point, ...base.map((c, k) => mix(c, skin[k], 0.37 * ease((t - 0.23) / 0.7)))];
      });
    }
  }
  // Small sweep-back accents follow the temple. A lower root stays warm
  // where the hair thins, while the long end runs under the crown.
  // Alternate two departure angles on the helix side of each temple.
  // The short hairs start against the skin, loosen and vanish into the cap.
  for (const s of [-1, 1]) {
    const count = id === 3 ? 12 : 22;
    for (let j = 0; j < count; ++j) {
      const phi = j * 2.366 + s * 0.78 + id;
      const a = 0.81 + (0.88 * (j + 0.4 * sin(phi))) / count;
      const length = 0.14 + 0.054 * sin(phi);
      grid(silk, 1, 10, (u, t) => {
        const fan = sin(PI * t);
        const step = (0.0051 + 0.0017 * cos(phi)) * (u - 0.5) * fan ** 0.42;
        const v = 0.008 + 0.011 * cos(phi) + t * length;
        const sweep = 0.062 * t + (0.014 + 0.043 * sin(phi * 1.5)) * fan;
        const lift = 2.37 * (1 - ease(v / 0.063)) + 1.38 * fan - 1.5 * t ** 4;
        const pos = scalpLock(s * (a + sweep + step), v, lift);
        const fade = 0.53 * (1 - ease(t / 0.57)) ** 2;
        return [...pos, ...rootTone.map((c, k) => mix(c, skin[k], fade))];
      });
    }
    // The loose outermost fibres depart from the cap by a few mm at
    // the middle. Both ends are embedded, including on the far side.
    for (let j = 0; j < 11; ++j) {
      const phi = s + 2.47 * j + id;
      const start = 0.32 + j * 0.21 + 0.07 * cos(phi);
      grid(j % 3 ? lock : silk, 1, 17, (u, t) => {
        const arc = sin(PI * t);
        const v = 0.155 + 0.056 * sin(phi) + (0.67 + 0.098 * cos(phi)) * t;
        const a = start + 0.14 * t + 0.119 * arc * sin(phi + 3 * t);
        const lift = (11 + 4.7 * cos(phi)) * arc ** 1.3 - 1.62;
        return scalpLock(s * (a + (u - 0.5) * 0.0061 * arc ** 0.4), v, lift);
      });
    }
  }
  if (id === 3) {
    // Roots sit against the skull. The thinnest ends lean in toward
    // their neighbours before sweeping up into the gathered hair.
    for (const side of [-1, 1]) {
      for (let j = 0; j < 24; j++) {
        const phase = j * 2.54 + side,
          a = side * (0.025 + 0.074 * j + 0.014 * sin(phase));
        const temple = ease((abs(a) - 0.72) / 0.41),
          sweep = side * (0.063 + 0.046 * temple + 0.03 * sin(phase));
        for (const pair of [0, 1]) {
          const len = 0.2 + 0.056 * cos(phase + pair),
            toe = 0.013 + 0.013 * sin(phase + pair * 2.5);
          grid(silk, 1, 9, (u, t) => {
            const fan = (u - 0.5) * (pair ? 0.006 : 0.011) * sin(PI * t) ** 0.62;
            const angle = a + fan + sweep * t + pair * side * (0.034 - 0.022 * t);
            const v = toe + t * len;
            const lift = (1 - ease(v / 0.063)) * 2.09 + 1.27 - 2.04 * t ** 3;
            const point = scalpLock(angle, v, lift);
            const colour = base.map((c, k) => mix(c, skin[k], 0.56 * (1 - ease(t / 0.43))));
            return [...point, ...colour];
          });
        }
      }
    }
  }
  if (id === 1) {
    for (let i = -33; i <= 33; i++) {
      const phase = i * 3.77 + id;
      const a = 0.037 * i + 0.016 * sin(phase) + 0.011 * cos(phase * 2.18);
      const open = ease((abs(a) - 0.31) / 0.54);
      grid(silk, 1, 11, (u, t) => {
        const v = 0.014 + 0.013 * cos(phase) + (0.208 + 0.054 * sin(phase)) * t;
        const step = (u - 0.5) * (0.0082 + 0.003 * sin(phase)) * sin(t * PI) ** 0.5;
        const sweep = Math.sign(a) * (0.019 + 0.047 * open) * t;
        const lift = 2.28 * (1 - ease(v / 0.063)) + 0.93 + 0.6 * sin(t * PI) - 1.72 * t ** 4;
        const point = scalpLock(a + step + sweep + 0.017 * sin(t * PI + phase), v, lift);
        const tone = base.map((c, k) => mix(c, skin[k], 0.66 * (1 - ease(t / 0.52)) ** 2));
        return [...point, ...tone];
      });
    }
  }
  // A curved fan of 4 differently tapered hair cards with thinner, curling edges.
  // Follow the head's normals so a lock has depth when seen in profile.
  function tress(rows, seed, back = false) {
    const line = curve(rows);
    function pt(t, k, thickness) {
      const [x, y, z, r] = line(t),
        [a, b, c] = line(t - 0.001),
        [d, e, f] = line(t + 0.001);
      const nx = x * 0.85,
        nz = back ? z - 25 : z + 10,
        N = Math.hypot(nx, nz) || 1;
      const A = nz * (b - e),
        B = nz * (d - a) - nx * (f - c),
        C = nx * (e - b),
        D = Math.hypot(A, B, C) || 1;
      const width = r * k,
        H = r * (0.22 * (1 - k * k) + thickness);
      return [x + (width * A) / D + (H * nx) / N, y + (width * B) / D, z + (width * C) / D + (H * nz) / N];
    }
    // A dark underlayer closes the part; the points of the locks split below it.
    if (!back) grid(dark, 6, 14, (u, t) => pt(t * 0.69, (u - 0.5) * 1.82 * (1 - 0.34 * t ** 8), -0.035));
    let edge = -1;
    for (const [j, span] of [0.43, 0.81, 0.55, 0.29].entries()) {
      const phase = j * 3.7 + seed,
        start = edge,
        end = 1 - 0.058 * (1 + cos(phase));
      const tip = clamp(0.54 / Math.max(0.01, span * line(end)[3]));
      edge += span - 0.025;
      grid(j === 2 ? lock : dark, 3, 27, (u, v) => {
        // The shorter pieces stop before the end of the common curve.
        // Taper each one in its own coordinates so it cannot end in a flat cut.
        const t = v * end,
          taper = mix(1, tip * 0.43, ease((v - 0.65) / 0.35)),
          k = start + (0.5 + (u - 0.5) * taper) * span + 0.23 * sin(5 * t + phase) * t;
        const curl = t ** 4;
        const [x, y, z] = pt(t, k, 0.072 * sin(PI * u) * taper + 0.046 * cos(phase));
        return [x + 3.8 * curl * sin(phase), y - curl * (6 + 4 * cos(phase)), z + 1.4 * curl * cos(phase)];
      });
    }
    for (let j = 0; j < 5; j++) {
      const phase = seed + j * 2.4;
      grid(j % 3 === 1 ? lock : silk, 1, 23, (u, v) => {
        const t = 0.02 + v * (0.95 - 0.03 * sin(phase)),
          spread = j % 2 ? 1 : -1;
        const k =
          spread * (0.2 + 0.23 * j + 0.11 * sin(t * 7 + phase)) +
          (u - 0.5) * (0.059 + 0.017 * sin(phase)) * sin(t * PI);
        const [x, y, z] = pt(t, k, 0.087 + 0.06 * cos(phase));
        return [x + 3 * t ** 3 * cos(phase), y - 6 * t ** 4, z + (back ? -1 : 1) * 3 * sin(phase) * sin(PI * t)];
      });
    }
  }
  if (id === 0) {
    // Swept from the part by hand. Rows are centre, half width and twist.
    // The broad locks curl around the brow. Their thinnest fibres end independently.
    function brush(rows, seed, cards, flyaways) {
      const trace = curve(rows),
        phase = seed * 2.76;
      const rear = seed > 20,
        n = rear ? 20 : seed < 7 ? 36 : 30;
      function sample(t, k, lift) {
        const [x, y, z, r, roll] = trace(t);
        const [a, b, c] = trace(t - 0.0003),
          [d, e, f] = trace(t + 0.0003);
        const nx = x * 0.9,
          nz = z + 5,
          N = Math.hypot(nx, nz) || 1;
        const tx = (b - e) * nz,
          ty = (d - a) * nz - (f - c) * nx,
          tz = (e - b) * nx,
          L = Math.hypot(tx, ty, tz) || 1;
        const w = k * r;
        const extra = r * (0.27 * (1 - k * k) + k * roll + lift);
        return [x + (extra * nx) / N + (w * tx) / L, y + (w * ty) / L, z + (extra * nz) / N + (w * tz) / L];
      }
      // Underlay up to the split of the lock. No flat edge at its tip.
      grid(dark, seed < 7 ? 4 : 3, seed < 7 ? 19 : 14, (u, v) =>
        sample(v * 0.79, (2 * u - 1) * (1 - 0.44 * v * v), -0.09)
      );
      let edge = -1;
      for (let j = 0; j < cards; j++) {
        const a = phase + j * 2.9,
          K = 2 / cards,
          len = 0.951 + 0.046 * sin(a),
          start = edge;
        const span = K * (1 + 0.2 * sin(a * 1.19));
        edge += span;
        grid(j % 3 === 1 ? lock : dark, rear ? 3 : seed < 7 ? 4 : 3, n, (u, v) => {
          const t = v * len,
            sweep = (0.07 * sin(a + v * 4) + 0.043 * cos(a + v * 7)) * v;
          const taper = 1 - 0.965 * ease((v - 0.64) / 0.36);
          const k = start + span * 0.5 + (u - 0.5) * (span + 0.065) * taper + sweep;
          const lift = 0.064 * sin(u * PI) * taper + 0.051 * sin(a + 2 * v);
          const [x, y, z] = sample(t, k, lift);
          return [x + 1.9 * sin(a) * v ** 4, y - 4 * (1 + 0.96 * cos(a)) * v ** 6, z + 1.2 * cos(a) * v ** 4];
        });
      }
      const fibres = Math.ceil(flyaways * (rear ? 0.44 : 0.6));
      for (let i = 0; i < fibres; i++) {
        const a = phase + i * 1.632,
          k0 = (i / (fibres - 1) - 0.5) * 2.24;
        const end = 0.88 + 0.1 * cos(a),
          strandWidth = 0.117 + 0.093 * (1 + sin(a));
        // Root buried, tips finer than the midshaft, a little cross-sweep.
        const trajectory = t => {
          const k = k0 + 0.136 * sin(a + 5 * t) * t + 0.028 * cos(12 * t + a);
          const [x, y, z] = sample(t * end, k, 0.128 + 0.077 * cos(a + 3 * t));
          const flare = t ** 3;
          return [
            x + flare * (4.3 * cos(a) + 1.7 * sin(a + 9 * t)),
            y - flare * (5.1 + 3.8 * sin(a)),
            z + flare * 2.2 * cos(a)
          ];
        };
        grid(i % 5 === 1 ? silk : i % 2 ? dark : lock, 1, rear ? 16 : seed < 7 ? 28 : 23, (u, t) => {
          const [x, y, z] = trajectory(t),
            l = trajectory(clamp(t - 0.002)),
            r = trajectory(clamp(t + 0.002));
          const dx = r[0] - l[0],
            dy = r[1] - l[1];
          const w = (strandWidth * (2 * u - 1) * sin(t * PI) ** 0.48) / (Math.hypot(dx, dy) || 1);
          return [x - w * dy, y + w * dx, z + 0.28 * w * dy];
        });
      }
    }
    // The inner points open at the glabella. The longer weight sweeps left.
    brush(
      [
        [21, 110, 29, 2, 0],
        [17, 99, 53, 6, -0.08],
        [7, 84, 69, 14, 0.15],
        [-10, 68, 82, 19, 0.09],
        [-33, 51, 83, 18, -0.08],
        [-49, 33, 74, 13, 0.02],
        [-58, 11, 59, 7, 0.17],
        [-57, -16, 58, 0.16, 0.16]
      ],
      1,
      5,
      19
    );
    brush(
      [
        [22, 94, 46, 2, 0],
        [6, 83, 72, 10, 0.22],
        [-8, 63, 86, 12, 0.08],
        [-21, 43, 89, 10, -0.1],
        [-36, 30, 84, 6, -0.21],
        [-51, 16, 71, 0.15, 0]
      ],
      2,
      5,
      17
    );
    brush(
      [
        [17, 85, 54, 1, 0],
        [7, 72, 78, 5, 0.11],
        [-1, 53, 89, 7, 0.12],
        [-4, 39, 93, 5, 0.07],
        [-15, 25, 94, 0.1, 0]
      ],
      3,
      3,
      10
    );
    brush(
      [
        [6, 115, 15, 1, 0],
        [13, 101, 46, 5, 0.04],
        [31, 85, 64, 14, -0.03],
        [47, 67, 70, 16, 0.06],
        [53, 48, 70, 12, 0.09],
        [65, 27, 52, 9, -0.1],
        [74, 8, 30, 0.1, 0.08]
      ],
      4,
      5,
      17
    );
    brush(
      [
        [12, 92, 52, 1, 0],
        [22, 76, 77, 10, 0.28],
        [30, 55, 83, 8, 0.2],
        [36, 40, 83, 6, 0.17],
        [48, 25, 72, 0.2, 0.1]
      ],
      5,
      3,
      11
    );
    brush(
      [
        [17, 114, 25, 1, 0],
        [11, 104, 47, 5, 0.06],
        [-7, 94, 61, 12, -0.07],
        [-36, 79, 73, 18, 0.2],
        [-63, 58, 61, 15, 0.23],
        [-72, 35, 44, 8, 0.15],
        [-70, 13, 40, 0.1, 0.04]
      ],
      6,
      4,
      13
    );
    // Short split wisps grow from under the part, then twist into space.
    // They stay close to the brow without drawing through either eye.
    function down(rows, seed, amount) {
      const axis = curve(rows);
      const wisps = Math.ceil(amount * 0.46);
      for (let j = 0; j < wisps; j++) {
        const k = seed + j * 1.875,
          side = (2 * j) / (wisps - 1) - 1;
        const len = 0.88 + 0.105 * cos(k + 2.88);
        const radius = (0.113 + 0.074 * sin(3 * k) ** 2) * (j % 4 ? 1 : 1.26);
        function path(t) {
          const [x, y, z, w] = axis(t * len);
          const dy = sin(k) * t ** 4;
          return [x + side * w + sin(6 * t + k) * 1.26 * t, y + dy * 3.2, z + 1.8 * sin(k + 3 * t) * t];
        }
        grid(j % 4 === 1 ? lock : j % 3 ? silk : dark, 1, 26, (u, t) => {
          const [x, y, z] = path(t),
            A = path(clamp(t - 0.001)),
            B = path(clamp(t + 0.001));
          const dx = B[0] - A[0],
            dy = B[1] - A[1];
          const r = (radius * (2 * u - 1) * sin(t * PI) ** 0.51) / (Math.hypot(dx, dy) || 1);
          return [x - r * dy, y + r * dx, z + 0.4 * r * dy];
        });
      }
    }
    // Undulating, irregular spacing across the open half of the forehead.
    brush(
      [
        [13, 88, 60, 1, 0],
        [15, 72, 83, 5, 0.08],
        [11, 55, 88, 5, 0.18],
        [12, 37, 92, 3, 0.14],
        [6, 25, 92, 0.1, 0.05]
      ],
      19,
      3,
      9
    );
    brush(
      [
        [26, 81, 67, 1, 0],
        [25, 67, 82, 6, 0.19],
        [25, 50, 87, 5, -0.17],
        [30, 37, 86, 3, 0.07],
        [29, 23, 86, 0.1, 0.03]
      ],
      20,
      3,
      6
    );
    down(
      [
        [10, 75, 74, 1],
        [8, 58, 91, 2],
        [9, 40, 95, 2],
        [4, 23, 96, 1.7],
        [-4, 10, 94, 4]
      ],
      5,
      8
    );
    down(
      [
        [18, 75, 76, 1],
        [15, 56, 91, 2],
        [18, 40, 91, 2],
        [16, 30, 94, 1.7],
        [12, 18, 93, 3]
      ],
      9,
      6
    );
    down(
      [
        [18, 72, 81, 1],
        [20, 56, 88, 1.5],
        [23, 40, 91, 2],
        [22, 27, 93, 1.3],
        [26, 17, 93, 3]
      ],
      4,
      5
    );
    down(
      [
        [-4, 70, 80, 2],
        [-8, 53, 94, 2],
        [-11, 37, 95, 3],
        [-18, 24, 95, 2],
        [-31, 15, 89, 3]
      ],
      7,
      8
    );
    down(
      [
        [33, 71, 71, 2],
        [37, 57, 84, 4],
        [43, 40, 85, 2],
        [51, 22, 74, 4],
        [56, 2, 67, 1]
      ],
      13,
      6
    );
    // Long, dissimilar wisps over the leading locks.
    down(
      [
        [10, 95, 49, 2],
        [-12, 83, 81, 4],
        [-34, 64, 89, 4],
        [-51, 44, 83, 4],
        [-60, 25, 67, 2]
      ],
      3,
      9
    );
    down(
      [
        [1, 84, 65, 3],
        [-11, 65, 91, 3],
        [-27, 47, 95, 4],
        [-43, 31, 85, 4],
        [-56, 17, 72, 2]
      ],
      17,
      8
    );
    down(
      [
        [12, 87, 61, 2],
        [27, 74, 83, 3],
        [43, 60, 83, 3],
        [58, 50, 73, 3],
        [68, 31, 58, 1]
      ],
      10,
      6
    );
    for (const s of [-1, 1]) {
      // Bundles from the crown wrap over the join with the free lengths.
      brush(
        [
          [s * 29, 95, -36, 3, 0.03],
          [s * 60, 78, -48, 19, -0.13],
          [s * 77, 46, -54, 21, 0.11],
          [s * 81, 12, -62, 18, 0.03],
          [s * 84, -25, -73, 13, 0.12],
          [s * 78, -72, -87, 0.1, 0.03]
        ],
        26 + s,
        5,
        7
      );
      brush(
        [
          [s * 49, 89, -22, 1, 0],
          [s * 70, 60, -30, 11, 0.12],
          [s * 77, 32, -36, 14, 0.09],
          [s * 81, 3, -40, 13, 0.02],
          [s * 79, -32, -50, 10, 0.2],
          [s * 76, -84, -67, 0.12, 0.07]
        ],
        34 + s,
        4,
        7
      );
      down(
        [
          [s * 60, 67, 46, 2],
          [s * 72, 39, 53, 2],
          [s * 75, 16, 48, 3],
          [s * 67, -11, 49, 4],
          [s * 65, -36, 56, 3],
          [s * 72, -69, 42, 2]
        ],
        8 + s,
        8
      );
      down(
        [
          [s * 70, 36, 40, 1],
          [s * 68, 14, 53, 2],
          [s * 61, -7, 63, 3],
          [s * 62, -19, 63, 2.7],
          [s * 57, -27, 62, 2]
        ],
        20 + s,
        4
      );
    }
    // Crescent locks behind the pin and the little flyaways at the silhouette.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 14; i++) {
        const phase = i * 1.7 + s * 3,
          start = 0.1 + i * 0.145 + 0.02 * cos(phase);
        grid(i % 4 === 2 ? silk : lock, 1, 15, (u, t) => {
          const a = s * (start + (u - 0.5) * 0.006 + 0.23 * sin(t * PI) + 0.09 * t);
          const v = 0.076 + t * (0.76 + 0.11 * sin(phase));
          return scalpLock(a, v, 0.18 + (1.2 - cos(phase)) * sin(t * PI));
        });
      }
      brush(
        [
          [s * 53, 78, 46, 1, 0],
          [s * 67, 53, 49, 12, 0.06],
          [s * 74, 23, 37, 11, 0.11],
          [s * 72, 5, 39, 7, 0.18],
          [s * 68, -15, 44, 6, 0.2],
          [s * 73, -39, 34, 0.1, 0]
        ],
        7 + s,
        3,
        8
      );
      brush(
        [
          [s * 48, 65, 61, 1, 0],
          [s * 60, 43, 58, 9, 0.05],
          [s * 60, 11, 61, 5, 0.03],
          [s * 64, -22, 60, 3, -0.18],
          [s * 56, -49, 62, 1.4, 0.07],
          [s * 50, -59, 58, 0.1, 0.11]
        ],
        11 + s,
        3,
        8
      );
      const offset = s < 0 ? 0 : 15;
      brush(
        [
          [s * 65, 53, 29, 1, 0],
          [s * 74, 23, 29, 7, 0.07],
          [s * 72, -4, 35, 6, 0.12],
          [s * 67, -36, 53, 5, 0.17],
          [s * 71, -76 + offset, 51, 3, -0.06],
          [s * 60, -112 + offset, 44, 0.1, -0.09]
        ],
        16 + s,
        3,
        9
      );
    }
  }
  // Isolated flyaways follow the comb direction. Lift the middle lightly,
  // then tuck both ends back into the base so nothing floats over the part.
  if (id === 3 || id === 0)
    for (const side of [-1, 1]) {
      for (let j = 0; j < 26; j++) {
        const phase = j * 2.399 + side * 0.53 + id;
        const angle = side * (0.13 + 0.087 * j + 0.061 * sin(phase));
        const baseT = 0.025 + 0.056 * (1 + sin(phase * 3));
        const end = 0.36 + 0.13 * cos(phase) + 0.13 * (1 + sin(phase * 2.4));
        const lift = 1.9 + 2.5 * (1 + cos(phase));
        const spread = 0.00095 + 0.0013 * (0.5 + 0.5 * sin(phase + 0.24));
        grid(j % 5 === 2 ? silk : j % 3 ? dark : lock, 1, 13, (u, t) => {
          const f = sin(PI * t),
            v = baseT + end * t;
          const a = angle + side * (0.105 + 0.052 * cos(phase)) * f + 0.023 * sin(phase + 9 * t) * f;
          return scalpLock(a + spread * (u - 0.5) * 2 * f ** 0.47, v, lift * f ** 0.84 - 0.66);
        });
      }
    }
  // A few broken crown locks pushed upward from beneath the edge.
  // t=0 is buried. The free tip continues into the knot, never out towards the skin.
  if (id === 1 || id === 3) {
    const warrior = id === 3;
    for (let i = 0; i < 19; i++) {
      const a = warrior ? (i - 9.38) * 0.19 + 0.038 * sin(i * 2.41) : (i - 10.4) * 0.102 + 0.018 * sin(i * 3.21),
        skip = sin(3.5 * i);
      const len = (warrior ? 0.7 : 0.59) + 0.15 * sin(i * 1.4);
      const width = warrior ? 0.159 + 0.05 * skip : 0.126 + 0.04 * skip;
      const bend = warrior ? 0.23 * sin(a - 0.24) - 0.13 * cos(2 * a) : 0.15 * sin(a);
      function comb(u, t, offset = 0) {
        const f = sin(t * PI),
          m = u - 0.5;
        const b = a + bend * f + width * m * (0.16 + 0.84 * f) + (warrior ? 0.043 * sin(7 * t + i) * f : 0);
        const v = (warrior ? 0.089 + 0.021 * skip : 0.097) + t * len;
        const lift = (warrior ? 1.86 : 2.2) * (0.79 - 0.18 * skip) * f ** 0.9;
        const d = lift * (0.23 + 0.82 * sin(u * PI)) - 0.57 * (1 - f) + offset;
        return scalpLock(b, v, d);
      }
      grid(i % 4 ? dark : lock, 3, 28, comb);
      for (const j of [0.28, 0.72])
        grid(i % 2 ? silk : lock, 1, 17, (u, t) => comb(j + 0.044 * (u - 0.5) * sin(PI * t), t, warrior ? 0.76 : 0.58));
    }
  }
  for (const s of [-1, 1]) {
    const X = s * w;
    const q = (x, y, z, r) => [X + s * x, y, z, r];
    if (id === 3) {
      // Sweep the temple forward over the cheekbone, then turn it back
      // toward the ear. Leave one shorter wisp on the exposed side.
      tress(
        [
          q(-10, 79, -8, 2),
          q(2, 61, 11, 9),
          q(4, 41, 22, 11),
          q(0, 25, 33, 9),
          q(-5, 8, 36, 5),
          q(-6, -6, 32, 3),
          q(-7, s < 0 ? -19 : -11, 33, 0.13)
        ],
        3 + s
      );
      tress(
        [
          q(-18, 74, 23, 2),
          q(-7, 54, 38, 6),
          q(-9, 39, 48, 5),
          q(-14, 20, 54, 3.6),
          q(-12, 4, 52, 1.8),
          q(-10, -9, 45, 0.13)
        ],
        9 + s
      );
      if (s > 0) {
        // The shorter half of the part arcs across the open temple,
        // ending well clear of the eyebrow.
        const line = curve([
          [9, 105, 43, 1],
          [14, 87, 67, 5],
          [25, 74, 78, 7],
          [36, 64, 78, 5.4],
          [47, 55, 74, 3.2],
          [53, 42, 68, 0.15]
        ]);
        for (const j of [-1, 0, 1]) {
          const len = j === 0 ? 0.948 : j === 1 ? 0.867 : 1;
          grid(j === 0 ? dark : lock, j === 0 ? 4 : 2, 20, (u, t) => {
            const [x, y, z, r] = line(t * len);
            const k = j * 0.87 + (u - 0.5) * (j === 0 ? 1.81 : 0.61) * (1 - 0.979 * t ** 6);
            return [x + k * r + j * 2.1 * t ** 3, y + k * r * 0.62, z + r * (0.35 * sin(PI * u) - 0.53 * k)];
          });
        }
        for (const j of [-1, 1])
          glimmer(
            lock,
            18,
            t => {
              const [x, y, z, r] = line(t * (0.945 - 0.055 * j));
              const wisp = j * (r + 1.8 + sin(6 * t));
              return [x + wisp, y + 0.62 * wisp - 4 * t ** 4, z - 0.48 * wisp + 0.12 * r];
            },
            t => 0.47 * sin(PI * t) ** 0.54
          );
      } else {
        // Three irregular strokes, split above the wounded brow.
        // Keep a wedge of skin between their tips and the upper eyelid.
        tress(
          [
            [24, 108, 33, 1],
            [19, 94, 60, 7],
            [5, 83, 75, 10],
            [-21, 72, 84, 11],
            [-45, 58, 79, 9.5],
            [-58, 42, 70, 6],
            [-63, 21, 59, 3.8],
            [-61, 7, 60, 0.15]
          ],
          17
        );
        tress(
          [
            [16, 88, 55, 1],
            [7, 77, 79, 7],
            [-6, 64, 90, 8.6],
            [-27, 52, 91, 7.1],
            [-44, 39, 83, 4.2],
            [-51, 24, 76, 1.9],
            [-50, 15, 74, 0.12]
          ],
          8
        );
        tress(
          [
            [12, 77, 66, 0.9],
            [7, 65, 86, 3.4],
            [-2, 54, 93, 3.1],
            [-18, 44, 94, 2.2],
            [-30, 34, 90, 1.1],
            [-34, 28, 87, 0.12]
          ],
          4
        );
      }
    } else {
      tress([q(-8, 57, 15, 1), q(-1, 39, 20, 10), q(1, 21, 24, 10), q(-3, 4, 24, 8), q(-6, -24, 25, 0.15)], 3 + s);
    }
    if (id === 1) {
      // Swept up high, only a few short S-shaped flyaways touch the cheek.
      tress(
        [
          q(-14, 54, 40, 1),
          q(-2, 36, 41, 5),
          q(-5, 15, 47, 4.5),
          q(-8, -4, 44, 3),
          q(-1, -23, 39, 2),
          q(-5, s < 0 ? -38 : -48, 46, 0.12)
        ],
        6 + s
      );
    }
    if (id === 2) {
      if (s < 0) {
        // A short split forelock lies ahead of the broad sweep.
        tress(
          [
            [28, 77, 64, 1],
            [16, 62, 83, 5],
            [3, 45, 91, 4.4],
            [-10, 33, 96, 2.2],
            [-22, 26, 95, 1.3],
            [-30, 20, 89, 0.11]
          ],
          7
        );
        tress(
          [
            [32, 79, 60, 1],
            [16, 66, 78, 11],
            [-10, 50, 84, 14],
            [-39, 33, 79, 17],
            [-59, 9, 64, 12],
            [-55, -23, 65, 6],
            [-62, -49, 64, 0.2]
          ],
          9
        );
        tress(
          [
            [30, 83, 59, 1],
            [19, 77, 76, 12],
            [-22, 61, 81, 14],
            [-55, 46, 68, 17],
            [-69, 20, 44, 11],
            [-73, -11, 30, 0.1]
          ],
          13
        );
      } else
        tress(
          [
            [15, 74, 65, 1],
            [46, 72, 69, 12],
            [63, 54, 59, 12],
            [76, 30, 35, 10],
            [72, 4, 32, 0.1]
          ],
          14
        );
      tress(
        [
          q(-14, 60, 41, 2),
          q(-1, 35, 45, 8),
          q(-5, 7, 48, 9),
          q(-6, -30, 52, 6),
          q(-1, -71, 40, 4),
          q(-5, s < 0 ? -119 : -107, 37, 0.1)
        ],
        5 + s
      );
    }
  }

  // Separate volumes for the tucked nape, long loose lengths and the raised tail.
  function fall(rows, twist) {
    const path = curve(rows);
    function wave(a, t, d = 0) {
      const [x, y, z, rx, rz] = path(t),
        c = a + twist * t + 0.15 * sin(PI * t);
      const lift = 1 + 0.053 * sin(11 * a + 0.5 * sin(t * 9)) + 0.023 * sin(24 * a + 1 * t) + d;
      return [x + rx * lift * sin(c), y + 8 * t * t * cos(4 * a), z + rz * lift * cos(c)];
    }
    grid(dark, 66, 30, (u, t) => wave(T * u, t));
    for (let j = 0; j < 16; j++)
      glimmer(
        j % 3 ? lock : silk,
        20,
        t => wave((T * j) / 16, 0.015 + 0.95 * t, 0.003),
        t => 1.05 * sin(t * PI)
      );
  }
  if (id === 0) {
    // The centre of the fall hugs the nape, then clears the collar. The
    // outer locks part from it before the tips turn back towards the waist.
    const flow = curve([
      [0, 98, -68, 29, 17],
      [-1, 46, -79, 64, 34],
      [4, -19, -86, 76, 39],
      [0, -89, -97, 77, 36],
      [-5, -158, -124, 83, 31],
      [0, -222, -148, 93, 27],
      [10, -288, -152, 96, 21],
      [11, -352, -139, 85, 13],
      [6, -410, -125, 78, 10]
    ]);
    grid(dark, 24, 20, (u, t) => {
      const [x, y, z, w, d] = flow(t * 0.88),
        a = T * u + 0.16 * sin(6 * t),
        fade = 1 - 0.992 * ease((t - 0.62) / 0.38);
      return [x + w * sin(a) * fade, y, z + d * cos(a) * fade];
    });
    // Across the nape: position, half width, length, curl, depth, roll.
    const falls = [
      [-0.94, 17, 0.82, -10, 2, 0.98],
      [-0.75, 19, 0.913, 8, -2, 0.48],
      [-0.51, 28, 0.858, -9, -3, 0.28],
      [-0.24, 24, 0.948, 8, -7, 0.07],
      [0.08, 31, 0.997, 8, -2, -0.1],
      [0.39, 15, 0.875, -10, -7, -0.22],
      [0.64, 26, 0.883, -7, -3, -0.29],
      [0.85, 19, 0.734, 9, 1, -0.66],
      [0.97, 15, 0.847, -10, 11, -1.04]
    ];
    for (const [i, [at, radius, length, curl, depth, roll]] of falls.entries()) {
      const phase = i * 2.37 + 1.1,
        reach = Math.sqrt(1 - at * at);
      function point(t, a, lift = 0) {
        const [x, y, z, w, d] = flow(t * length);
        const open = ease((t - 0.47) / 0.53),
          end = ease((t - 0.79) / 0.21);
        const spread = (0.58 + 0.42 * ease(t / 0.28)) * (1 - 0.61 * open - 0.383 * end);
        const twist = roll + 0.23 * sin(phase + 6 * t) - 0.39 * end,
          ridge = 1 + 0.09 * cos(3 * a + phase + t * 2.7);
        const across = (radius * spread * ridge + lift) * sin(a),
          along = ((3 + radius * 0.15) * spread * ridge + lift) * cos(a);
        return [
          x +
            at * w * (1 - 0.18 * open) +
            curl * end +
            7 * sin(9 * t + phase) * t +
            across * cos(twist) -
            along * sin(twist),
          y,
          z - reach * d + depth + 3.1 * cos(phase + 9 * t) - 6 * open + across * sin(twist) + along * cos(twist)
        ];
      }
      grid(i === 2 || i === 5 ? lock : dark, 8, 22, (u, t) => point(t, T * u));
      // Fine edges peel away from the same curve. Their ends disagree
      // slightly in length and curl, even within a single lock.
      for (let j = 0; j < 5; j++) {
        const k = phase + j * 2.54,
          angle = 1.79 + 0.66 * j + 0.21 * cos(k);
        grid(j === 1 || j === 3 ? silk : lock, 1, 23, (u, t) => {
          const a = angle + 0.26 * sin(k + 8 * t);
          const loose = ease((t - 0.53) / 0.47);
          const lift = 1.2 + 0.8 * sin(t * 10 + k) + loose * (6.5 + 4 * cos(k));
          const [x, y, z] = point(t * (0.946 + 0.054 * sin(k)), a, lift);
          const r = (u - 0.5) * sin(PI * t) ** 0.49 * (0.85 + 0.38 * sin(k));
          const side = roll - a;
          return [x + r * cos(side) + loose * 5 * cos(k), y - 18 * t ** 5, z + r * sin(side)];
        });
      }
    }
    for (const s of [-1, 1]) {
      // Tuck the leading edge behind the ear and follow the shoulder
      // without drawing a hard seam between the side and back pieces.
      const trace = curve([
        [s * 55, 42, -58, 9],
        [s * 76, -27, -54, 18],
        [s * 72, -81, -64, 21],
        [s * 80, -148, -101, 19],
        [s * 89, -206, -126, 5],
        [s * 86, -245, -142, 0.5]
      ]);
      grid(dark, 4, 16, (u, t) => {
        const [x, y, z, r] = trace(t);
        return [x + s * r * (0.22 * sin(PI * u) - 0.35 * u), y, z + r * (1 - 2 * u)];
      });
      const loose = curve([
        [s * 22, 90, -86],
        [s * 67, 38, -99],
        [s * 88, -31, -98],
        [s * 88, -99, -109],
        [s * 94, -157, -137],
        [s * 106, -242, -157],
        [s * (97 + 10 * s), -290, -164],
        [s * (71 + 14 * s), -339 + s * 17, -146]
      ]);
      for (const j of [0, 1]) {
        glimmer(
          j === 1 ? silk : lock,
          24,
          t => {
            const [x, y, z] = loose(t * (0.98 - 0.034 * j));
            return [x + 3 * sin(8 * t + j) - s * (4 + 14 * t ** 4), y, z + 3 * cos(9 * t + j)];
          },
          t => (0.42 + 0.105 * j) * sin(PI * t) ** 0.77
        );
      }
    }
  }
  if (id === 2) {
    fall(
      [
        [0, 63, -69, 58, 32],
        [0, 5, -79, 83, 44],
        [1, -94, -94, 81, 42],
        [-2, -182, -126, 92, 40],
        [8, -275, -153, 110, 38],
        [21, -386, -112, 8, 5]
      ],
      -0.22
    );
  }
  if (id === 0 || id === 2) {
    // Bridge the nape and the loose lengths with a fan of long overlapping
    // locks. Their roots lie under the lifted knot and their tips separate
    // over the fall rather than following a hard horizontal intersection.
    const nape = curve([
      [109, 46, -52, 23],
      [79, 70, -47, 61],
      [38, 84, -52, 69],
      [1, 89, -62, 67],
      [-41, 92, -78, 59],
      [-94, 91, -93, 54],
      [-176, 100, -126, 47]
    ]);
    for (let j = -7; j <= 7; ++j) {
      const phi = j * 2.74 + 0.81 * id;
      const theta = 0.158 * j + 0.012 * sin(phi);
      const reach = 0.76 + 0.09 * sin(phi) + 0.04 * cos(phi * 2.21);
      function feather(u, t, accent) {
        const [y, rx, z, rz] = nape(t * reach);
        const lobe = sin(PI * t);
        const wave = 0.038 * sin(6.4 * t + phi) * t;
        const angle =
          theta +
          wave +
          0.037 * cos(4 * t) +
          (u - 0.5) * (0.212 + 0.038 * cos(phi)) * (1 - 0.98 * ease((t - 0.39) / 0.61));
        const lift = (1.8 + 1.36 * sin(PI * u) + 1.08 * cos(phi) + accent) * lobe - 3.2 * t ** 6;
        const gathered = id === 0 ? 5 * bell(y, 50, 38) * cos(angle) ** 2 : 0;
        return [(rx + lift) * sin(angle) + 0.94 * t, y, z - (rz + lift + gathered) * cos(angle)];
      }
      grid(j % 4 === 1 ? lock : dark, 2, 20, (u, t) => feather(u, t, 0));
      if (j % 2) {
        grid(silk, 1, 18, (u, t) => feather(0.47 + 0.23 * cos(phi + t * 6) + 0.025 * (u - 0.5) * sin(PI * t), t, 1.43));
      }
    }
    for (const s of [-1, 1]) {
      // Long sections are combed behind the shoulder before they fan out.
      tress(
        [
          [s * (w - 16), 43, -50, 4],
          [s * (w - 1), 8, -48, 12],
          [s * (w + 3), -46, -48, 14],
          [s * (w - 3), -106, -67, 15],
          [s * (w + 5), -167, -104, 17],
          [s * (w + 4), -230, -136, 10],
          [s * (w + 21), -317, -137, 0.1]
        ],
        21 + s,
        true
      );
    }
  }
  if (id === 1) {
    fall(
      [
        [0, 129, -55, 19, 19],
        [1, 133, -95, 32, 25],
        [5, 103, -128, 45, 34],
        [15, 28, -143, 51, 43],
        [29, -105, -143, 56, 40],
        [57, -208, -128, 45, 32],
        [56, -355, -169, 4, 4]
      ],
      0.61
    );
    for (const s of [-1, 1]) {
      const silkPath = curve([
        [s * 18, 129, -62],
        [s * 37, 132, -104],
        [s * 42, 88, -142],
        [s * 38, 15, -146],
        [s * 70, -89, -171],
        [s * 72, -210, -161]
      ]);
      grid(jade, 4, 42, (u, t) => {
        const [x, y, z] = silkPath(t),
          d = (u - 0.5) * 13;
        return [x + s * d * cos(t * 8), y - t * t * 12 * u, z + d * sin(t * 8)];
      });
    }
  }
  const by = [112, 126, 119, 127][id],
    bz = [-63, -46, -36, -28][id];
  // Coiled hair under the pin or crown.
  grid(dark, id === 0 ? 54 : 64, id === 0 ? 20 : 26, (u, t) => {
    const a = u * T,
      theta = t * PI;
    const r = sin(theta) * (1 + 0.061 * cos(11 * a + 2 * theta) + 0.009 * cos(32 * a));
    return [
      [45, 35, 30, 32][id] * sin(a) * r,
      by - [36, 31, 30, 33][id] * cos(theta),
      bz + cos(a) * [46, 40, 35, 34][id] * r
    ];
  });
  for (let j = 0; j < 11; j++)
    glimmer(
      lock,
      16,
      t => {
        const b = t * PI,
          a = (j * T - 2 * b) / 11,
          r = sin(b) * 1.061;
        return [
          sin(a) * [45, 35, 30, 32][id] * r,
          by - cos(b) * [36, 31, 30, 33][id],
          bz + cos(a) * [46, 40, 35, 34][id] * r
        ];
      },
      t => 0.62 * sin(t * PI)
    );
  if (id === 0) {
    // The pin holds the bulk of the twist. Let a handful of strands
    // describe its outside curvature rather than a solid circle.
    for (let j = 0; j < 10; ++j) {
      const phi = j * 2.4;
      glimmer(
        j % 4 === 2 ? silk : lock,
        18,
        t => {
          const b = (0.19 + 0.78 * t) * PI;
          const a = phi + 0.78 * t + 0.11 * sin(6 * t + phi);
          const lift = (4.6 + 2.4 * cos(phi)) * sin(PI * t) - 1.33;
          const r = sin(b) * (1 + 0.057 * cos(11 * a + 2 * b));
          return [sin(a) * (45 + lift) * r, by - cos(b) * (36 + lift), bz + cos(a) * (46 + lift) * r];
        },
        t => (0.156 + 0.042 * cos(phi)) * sin(t * PI) ** 0.48
      );
    }
  }

  // Each ornament is made of curved surfaces visible in front view and in profile.
  function pin(width, y, z, tilt) {
    strand(
      gilt,
      8,
      t => [width * ((id === 0 ? 1.46 : 2) * t - 1), y - tilt * ((id === 0 ? 1.46 : 2) * t - 1), z],
      t => 0.22 + 1.96 * (1 - t * t),
      1,
      8
    );
    ball(pale, -width, y + tilt, z, 3.7);
    ball(jade, -width - 6, y + tilt + (tilt / width) * 6, z, 6, 4.5, 4.5);
    ball(gilt, -width - 12, y + tilt + (tilt / width) * 12, z, 1.8);
  }
  function blossom(x, y, z, r) {
    for (let i = 0; i < 10; i++) {
      const a = (i * T) / 10,
        scale = i % 2 ? 0.72 : 1;
      grid(i % 2 ? jade : light, 6, 9, (u, v) => {
        const d = r * v * scale,
          s = sin(PI * v) ** 0.62;
        const off = r * (u - 0.5) * 0.46 * s;
        return [
          x + cos(a) * d - sin(a) * off,
          y + sin(a) * d + cos(a) * off,
          z + 3 * (i % 2) + 3 * s + 1.6 * cos(PI * u) + 0.4 * i - 0.26 * (cos(a) * d - sin(a) * off)
        ];
      });
    }
    ball(gilt, x, y, z + 5, r * 0.27, r * 0.27, 3);
    ball(pale, x, y, z + 7, r * 0.15, r * 0.15, 2);
  }
  function drop(x, y, z, len) {
    const path = t => [x - 0.6 * t, y - len * t, z + t];
    strand(gilt, 6, path, () => 0.61, 1, 6);
    for (const t of [0.22, 0.65, 1]) ball(pale, ...path(t), 1.8);
    ball(jade, x - 0.6, y - len - 5, z + 1, 2.8, 5, 2.8);
    ball(pale, x - 0.6, y - len - 10, z + 1, 1.4);
  }
  if (id === 0) {
    for (const s of [-1, 1]) curtain({ grid }, s, dark, silk, lock);
    pin(92, 100, -49, 17);
    tube(
      gilt,
      [
        [-39, 98, -24],
        [-63, 83, 1],
        [-83, 76, 9],
        [-98, 83, 11]
      ],
      1.55
    );
    for (const [x, y, r] of [
      [-68, 82, 19],
      [-86, 76, 13],
      [-51, 95, 11]
    ])
      blossom(x, y, 13, r);
    drop(-89, 74, 12, 45);
    drop(-97, 81, 11, 32);
    for (const s of [-1, 1]) {
      const path = t => scalpLock(s * (0.43 + t * 0.94), 0.42 - 0.2 * t, 1.4 - 2.5 * (1 - t) ** 8);
      strand(gilt, 26, path, () => 0.74, 1, 5);
      for (let j = 0; j < 5; j++) ball(light, ...path(j / 5), 1.8);
    }
  }
  if (id === 1) {
    pin(64, 128, -50, 7);
    // A band tied around the base of the plume.
    grid(jade, 42, 8, (u, t) => [sin(T * u) * (36 - 2 * sin(PI * t)), 114 + t * 19, bz + cos(T * u) * 40]);
    for (let k = 0; k < 2; k++)
      strand(
        gilt,
        42,
        t => [sin(T * t) * 36.5, 115 + k * 17, bz + cos(T * t) * 40.3],
        () => 1.7
      );
    for (let k = -3; k <= 3; k++) {
      const a = k * 0.41,
        len = 33 - abs(k) * 3;
      grid(k % 2 ? gilt : pale, 6, 8, (u, v) => {
        const b = (u - 0.5) * 9 * sin(PI * v) ** 0.6;
        return [sin(a) * v * len + b * cos(a), 120 + cos(a) * v * len - b * sin(a), 5 + v * 3 + 1.8 * sin(PI * u)];
      });
    }
    tube(
      gilt,
      [
        [0, 124, -18],
        [0, 125, -5],
        [0, 125, 10]
      ],
      5,
      4
    );
    ball(gilt, 0, 125, 10, 9, 11, 4);
    ball(light, 0, 125, 14, 5.6, 8, 4);
  }
  if (id === 2 || id === 3) {
    const scholar = id === 2,
      rx = scholar ? 35 : 36,
      rz = scholar ? 40 : 39;
    pin(scholar ? 57 : 51, 136, bz, scholar ? 5 : 0);
    const rim = (a, t, offset = 0) => {
      const f = cos(a),
        height = scholar ? 37 + 4 * cos(4 * a) : 21 + 12 * f ** 10;
      const r = 1 + offset - 0.095 * sin(t * PI) + 0.05 * t;
      return [sin(a) * rx * r, 115 + t * height, bz + cos(a) * rz * r];
    };
    grid(jade, 64, 10, (u, t) => rim(T * u, t));
    if (scholar)
      grid(jade, 64, 5, (u, t) => {
        const [x, y, z] = rim(u * T, 1);
        return [x * t, mix(152, y, t), mix(bz, z, t)];
      });
    for (const t of [0, 0.96])
      strand(
        gilt,
        56,
        u => rim(T * u, t, 0.014),
        () => 1.47,
        1,
        7
      );
    for (let j = 0; j < 12; j++) {
      const a = (j * T) / 12;
      strand(
        j % 2 ? gilt : light,
        10,
        t => rim(a, t, 0.01),
        () => (j % 2 ? 0.69 : 1.33),
        1,
        5
      );
    }
    const cy = scholar ? 135 : 130;
    tube(
      gilt,
      [
        [0, cy, bz + rz - 6],
        [0, cy, bz + rz + 2]
      ],
      4,
      3
    );
    grid(gilt, 4, 4, (u, v) => [(u - v) * 11, cy + (u + v - 1) * 13, bz + rz + 3 * sin(PI * u) * sin(PI * v)]);
    ball(scholar ? light : jade, 0, cy, bz + rz + 3, 5.4, 8, 3);
  }
}

// The rear sheets follow the ear root, not the boundary of the whole skull.
// Z at the leading edge follows the antihelix behind the earring.
function curtain(g, side, dark, silk, lock) {
  const rows = [
    [60, 64, 18],
    [38, 70, 18],
    [24, 72, 10],
    [17, 70, 1],
    [9, 69, -6],
    [0, 69, -9],
    [-12, 70, -8],
    [-22, 69.8, -4],
    [-33, 68.4, -1.7],
    [-50, 65.8, -2.5],
    [-75, 65, -9],
    [-98, 68, -26],
    [-147, 70, -54],
    [-187, 84, -78],
    [-248, 81, -130]
  ];
  const line = curve(rows);
  const place = (u, t, lift = 0) => {
    u = mix(u, 0.57, ease((t - 0.81) / 0.19) * 0.991);
    const [y, x, z] = line(t),
      a = sin(PI * u),
      f = ease((t - 0.29) / 0.55);
    const w = (1.6 * cos(13 * u + 0.56 * sin(9 * t)) + 0.61 * cos(28 * u - 2 * t)) * (0.4 + 0.6 * a);
    return [
      side * (x + 5.4 * a + lift + w - 3.2 * u + f * 4 * sin(PI * u)),
      y - 4 * sin(2.4 * u) * t,
      z - u * (56 - 19 * f) - 2.4 * a + 1.07 * cos(17 * t + 7 * u) - 6 * t * t * u
    ];
  };
  g.grid(dark, 11, 34, place);
  // The swept crown ends behind the hairpin. Lay a narrow temple lock
  // across the join; its closest edge stays behind the ear.
  const temple = curve([
    [62, 74, -29, 2],
    [73, 57, -21, 13],
    [78, 41, -19, 17],
    [79, 26, -21, 16],
    [78, 12, -27, 12],
    [77, -12, -33, 5],
    [74, -38, -41, 0.2]
  ]);
  function sweep(u, t, lift) {
    const [x, y, z, r] = temple(t),
      k = 2 * u - 1;
    return [side * (x + lift + 1.8 * (1 - k * k)), y + 2.6 * k, z + k * r];
  }
  g.grid(dark, 4, 17, (u, t) => sweep(u, t, 0));
  for (let i = 0; i < 3; ++i) {
    g.grid(i === 1 ? silk : lock, 1, 16, (u, t) =>
      sweep(0.23 + 0.26 * i + 0.063 * cos(4 * t + i) + (u - 0.5) * 0.012 * sin(PI * t), t, 0.63 * sin(PI * t))
    );
  }
  for (let j = 0; j < 7; j++) {
    const start = 0.081 * j + 0.02;
    g.grid(j % 3 ? lock : silk, 1, 23, (u, t) =>
      place(start + 0.037 * sin(t * 7 + j) + (u - 0.5) * 0.014, t * 0.92, 1.21)
    );
  }
  // Short, irregular baby hairs tucked beneath the descending lock.
  for (let i = 0; i < 3; i++) {
    g.grid(i % 3 ? dark : lock, 1, 18, (u, t) => {
      const a = 0.202 + t * (0.422 + 0.042 * i),
        p = place(0, a, 0.11);
      p[2] += sin(t * PI) * (i * 0.57 + 0.45 * sin(13 * t + i) + 0.64 * u);
      p[0] -= side * 1.7 * sin(t * PI);
      return p;
    });
  }
}
