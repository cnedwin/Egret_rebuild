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
    { grid, strand, mat } = g;
  const dark = mat([0x211923, 0x21151b, 0x141825, 0x191719][id], 0.62);
  const lock = mat([0x30202b, 0x301f23, 0x1e2330, 0x272427][id], 0.59);
  const silk = mat([0x45313b, 0x462e28, 0x30354a, 0x363031][id], 0.63);
  const gilt = mat(0xd3a355, 0.36, 0.58),
    pale = mat(0xffdfa2, 0.29, 0.48);
  const jade = mat([0x7ecbb7, 0xab2534, 0x537e86, 0x262329][id], 0.29, 0.15);
  const light = mat([0xe0f3e7, 0xe64138, 0x8fc6c0, 0x8f723c][id], 0.34, 0.13);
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

  // On the layered portrait, fine highlights use narrow cards instead of
  // submillimetre tubes. Preserve the centreline and vary width along the arc.
  function glimmer(m, n, trace, r, flat, sides) {
    if (id !== 0) return strand(m, n, trace, r, flat, sides);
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
  const part = [0.21, 0.025, 0.32, 0.032][id];
  function edge(a) {
    const q = abs(a);
    const widow = [4, 8, 5, 7][id];
    return (
      [61, 65, 62, 61][id] -
      widow * bell(a, part, 0.137) +
      2.2 * sin(a * 5 + id) * bell(a, 0, 0.82) +
      1.1 * sin(a * 19) * bell(a, 0, 1) -
      (id === 3 ? 38 : 33) * ease((q - 0.43) / 0.72) -
      (id === 3 ? 21 : 22) * bell(q, 1.214, 0.112) +
      (id === 0 ? 6 : 0) * bell(q, 1.56, 0.22) -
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
  grid(dark, id === 0 ? 136 : 168, id === 0 ? 23 : 30, (u, t) => scalpLock((u - 0.5) * T, t));
  // Silky filaments fan from the part. Width dies out at each end of a stroke.
  for (let i = -26; i < 26; i++) {
    const a = ((i + 0.24 * sin(7 * i)) * T) / 52;
    glimmer(
      i % 4 ? silk : lock,
      16,
      t => scalpLock(a, 0.043 + 0.76 * t, 0.19),
      t => 0.09 + 0.29 * sin(PI * t),
      0.88,
      4
    );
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
        H = r * (0.31 * (1 - k * k) + thickness);
      return [x + (width * A) / D + (H * nx) / N, y + (width * B) / D, z + (width * C) / D + (H * nz) / N];
    }
    // A dark underlayer closes the part; the points of the locks split below it.
    if (!back) grid(dark, 6, 14, (u, t) => pt(t * 0.72, (u - 0.5) * 1.9, -0.035));
    let edge = -1;
    for (const [j, span] of [0.43, 0.81, 0.55, 0.29].entries()) {
      const phase = j * 3.7 + seed,
        start = edge,
        end = 1 - 0.058 * (1 + cos(phase));
      edge += span - 0.025;
      grid(j === 2 ? lock : dark, 4, 22, (u, v) => {
        const t = v * end,
          k = start + u * span + 0.15 * sin(5 * t + phase) * t;
        const curl = t ** 5;
        const [x, y, z] = pt(t, k, 0.11 * sin(PI * u) + 0.046 * cos(phase));
        return [x + 3 * curl * sin(phase), y - curl * 7, z + 1.4 * curl * cos(phase)];
      });
    }
    for (let j = 0; j < 8; j++) {
      const phase = seed + j * 2.4;
      grid(j % 3 === 1 ? lock : silk, 1, 23, (u, v) => {
        const t = 0.02 + v * (0.95 - 0.03 * sin(phase)),
          spread = j % 2 ? 1 : -1;
        const k = spread * (0.2 + 0.133 * j + 0.14 * sin(t * 7 + phase)) + (u - 0.5) * (0.06 + 0.027 * sin(phase));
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
        n = rear ? 18 : seed < 7 ? 32 : 26;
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
          len = 0.972 + 0.028 * sin(a),
          start = edge;
        const span = K * (1 + 0.2 * sin(a * 1.19));
        edge += span;
        grid(j % 3 === 1 ? lock : dark, rear ? 3 : seed < 7 ? 5 : 4, n, (u, v) => {
          const t = v * len,
            sweep = (0.07 * sin(a + v * 4) + 0.043 * cos(a + v * 7)) * v;
          const k = start + span * 0.5 + (u - 0.5) * (span + 0.08) * (1 - 0.72 * v ** 7) + sweep;
          const lift = 0.08 * sin(u * PI) + 0.04 * sin(a + 2 * v);
          const [x, y, z] = sample(t, k, lift);
          return [x + 1.9 * sin(a) * v ** 4, y - 4 * (1 + 0.96 * cos(a)) * v ** 6, z + 1.2 * cos(a) * v ** 4];
        });
      }
      for (let i = 0; i < flyaways; i++) {
        const a = phase + i * 1.632,
          k0 = (i / (flyaways - 1) - 0.5) * 2.24;
        const end = 0.89 + 0.104 * cos(a),
          strandWidth = 0.1 + 0.14 * (1 + sin(a));
        // Root buried, tips finer than the midshaft, a little cross-sweep.
        const trajectory = t => {
          const k = k0 + 0.13 * sin(a + 5 * t) * t + 0.024 * cos(12 * t + a);
          const [x, y, z] = sample(t * end, k, 0.1 + 0.09 * cos(a + 3 * t));
          const flare = t ** 3;
          return [
            x + flare * (3.3 * cos(a) + 1.7 * sin(a + 9 * t)),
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
        [21, 96, 39, 2, 0],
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
        [7, 102, 43, 1, 0],
        [32, 85, 65, 16, -0.03],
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
        [17, 102, 44, 1, 0],
        [-4, 95, 67, 14, -0.07],
        [-36, 80, 72, 19, 0.2],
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
      for (let j = 0; j < amount; j++) {
        const k = seed + j * 1.875,
          side = (2 * j) / (amount - 1) - 1;
        const len = 0.918 + 0.08 * cos(k + 2.88);
        const radius = (0.094 + 0.078 * sin(3 * k) ** 2) * (j % 4 ? 1 : 1.75);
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
          const r = (radius * (2 * u - 1) * sin(t * PI) ** 0.55) / (Math.hypot(dx, dy) || 1);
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
          [s * 58, -20, 66, 3],
          [s * 45, -37, 70, 3]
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
          return scalpLock(a, v, 0.12 - 2 * cos(phase) * sin(t * PI) + 1.4 * sin(t * PI));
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
  // A few broken crown locks pushed upward from beneath the edge.
  // t=0 is buried. The free tip continues into the knot, never out towards the skin.
  if (id === 1 || id === 3) {
    const warrior = id === 3;
    for (let i = 0; i < 14; i++) {
      const a = (i - 11.5) * 0.098 + 0.018 * sin(i * 3.21),
        skip = sin(3.5 * i);
      const len = 0.55 + 0.14 * sin(i * 1.4);
      const width = 0.165 + 0.078 * skip;
      const bend = warrior ? -0.28 - 0.1 * cos(2 * a) : 0.12 * sin(a);
      function comb(u, t, offset = 0) {
        const f = sin(t * PI),
          m = u - 0.5;
        const b = a + bend * f + width * m * (0.32 + 0.68 * f);
        const v = 0.012 + t * len;
        const lift = (warrior ? 4.4 : 2.7) * (0.79 - 0.18 * skip) * f ** 0.9;
        const d = lift * (0.23 + 0.82 * sin(u * PI)) - 0.99 * (1 - f) + offset;
        return scalpLock(b, v, d);
      }
      grid(i % 4 ? dark : lock, 5, 22, comb);
      for (const j of [0.22, 0.48, 0.79])
        grid(i % 2 ? silk : lock, 1, 15, (u, t) => comb(j + 0.051 * (u - 0.5) * sin(PI * t), t, 0.16));
    }
  }
  for (const s of [-1, 1]) {
    const X = s * w;
    const q = (x, y, z, r) => [X + s * x, y, z, r];
    // The top of each sideburn starts inside the temple instead of ending on its surface.
    tress(
      [q(-8, 57, 15, 1), q(-1, 39, 20, 10), q(1, 21, 24, 10), q(-3, 4, 24, 8), q(-6, id === 3 ? -17 : -24, 25, 0.15)],
      3 + s
    );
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
    grid(dark, id === 0 ? 60 : 66, id === 0 ? 24 : 30, (u, t) => wave(T * u, t));
    for (let j = 0; j < 16; j++)
      glimmer(
        j % 3 ? lock : silk,
        20,
        t => wave((T * j) / 16, 0.015 + 0.95 * t, 0.003),
        t => 0.13 + 0.53 * sin(t * PI),
        0.8,
        5
      );
  }
  if (id === 0 || id === 2) {
    fall(
      [
        [0, 63, -69, 58, 32],
        [0, 5, -79, 83, 44],
        [1, -94, -94, 81, 42],
        [-2, -182, -126, 92, 40],
        [8, -275, -153, 110, 38],
        [21, -386, -112, 8, 5]
      ],
      id === 0 ? 0.2 : -0.22
    );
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
      t => 0.83 * sin(t * PI),
      0.92,
      5
    );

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
    for (const s of [-1, 1]) curtain(g, s, dark, silk, lock);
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
    [-215, 92, -94]
  ];
  const line = curve(rows);
  const place = (u, t, lift = 0) => {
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
