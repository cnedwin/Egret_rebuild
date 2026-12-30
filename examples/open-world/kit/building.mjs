// SPDX-License-Identifier: Apache-2.0
// A small gatehouse made in code at three levels of detail: a stone base, a timber-framed upper floor that stands out
// over it, a hipped roof of single tiles, a chimney and a balcony. One geometry and one material a level.

const STONE = [0.26, 0.245, 0.215],
  PLASTER = [0.55, 0.48, 0.37],
  TIMBER = [0.13, 0.08, 0.05],
  TILE = [0.2, 0.075, 0.045],
  GLASS = [0.05, 0.07, 0.09];

export function createGatehouse(W, { seed = 1, seeded } = {}) {
  const wide = 9,
    deep = 7,
    base = 3.2,
    upper = 3,
    out = 0.45,
    eaves = 0.7,
    rise = 3.4;
  const levels = [0, 1, 2].map(level => {
    const random = seeded(seed * 31 + 7),
      positions = [],
      normals = [],
      colors = [],
      indices = [];
    const quad = (a, b, c, d, color) => {
      const u = b.map((value, i) => value - a[i]),
        v = d.map((value, i) => value - a[i]),
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
        length = Math.hypot(...n) || 1,
        first = positions.length / 3;
      for (const p of [a, b, c, d]) {
        positions.push(...p);
        normals.push(n[0] / length, n[1] / length, n[2] / length);
        colors.push(...color);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    };
    const block = (x0, y0, z0, x1, y1, z1, color, bottom = true) => {
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
      quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
      quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
      quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
      if (bottom) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    };
    const shade = (color, vary) => {
      const light = 1 + (random() - 0.5) * vary;
      return color.map(value => value * light);
    };
    const w = wide / 2,
      d = deep / 2;
    block(-w, -0.3, -d, w, base, d, STONE, false);
    if (level === 0) {
      // Courses of stones that stand a little out of the wall.
      for (let row = 0; row < 8; row++)
        for (const [long, place] of [
          [wide, (a, b, y0, y1, t) => block(a - w, y0, d, b - w, y1, d + t, shade(STONE, 0.5), false)],
          [wide, (a, b, y0, y1, t) => block(a - w, y0, -d - t, b - w, y1, -d, shade(STONE, 0.5), false)],
          [deep, (a, b, y0, y1, t) => block(w, y0, a - d, w + t, y1, b - d, shade(STONE, 0.5), false)],
          [deep, (a, b, y0, y1, t) => block(-w - t, y0, a - d, -w, y1, b - d, shade(STONE, 0.5), false)]
        ])
          for (let at = row % 2 ? -0.4 : 0; at < long; at += 0.8) {
            const a = Math.max(0, at) + 0.015,
              b = Math.min(long, at + 0.8) - 0.015;
            if (b > a) place(a, b, row * 0.4 + 0.015, row * 0.4 + 0.385, 0.03 + random() * 0.04);
          }
    }
    // The way through: dark leaves of a gate in a timber frame, on both sides.
    for (const side of [1, -1]) {
      const z = side * (d + 0.02);
      const slab = (x0, y0, x1, y1, thick, color) =>
        block(x0, y0, Math.min(z, z + side * thick), x1, y1, Math.max(z, z + side * thick), color, false);
      slab(-1.5, 0, 1.5, 2.6, 0.08, [0.09, 0.06, 0.04]);
      slab(-1.75, 0, -1.5, 2.85, 0.16, TIMBER);
      slab(1.5, 0, 1.75, 2.85, 0.16, TIMBER);
      slab(-1.75, 2.6, 1.75, 2.85, 0.16, TIMBER);
      if (level === 0)
        for (let i = 1; i < 10; i++) slab(-1.5 + i * 0.3 - 0.015, 0, -1.5 + i * 0.3 + 0.015, 2.6, 0.1, TIMBER);
    }
    const uw = w + out,
      ud = d + out,
      top = base + upper;
    block(-uw, base, -ud, uw, top, ud, PLASTER);
    const beam = level < 2 ? 0.09 : 0.05;
    /** Timbers and windows of one side, laid out along `long` and put in place by `at(across, up, outward)`. */
    const face = (long, at) => {
      const plank = (a, y0, b, y1, thick, color) => {
        quad(at(a, y0, thick), at(b, y0, thick), at(b, y1, thick), at(a, y1, thick), color);
        if (level === 2) return;
        quad(at(a, y1, thick), at(b, y1, thick), at(b, y1, 0), at(a, y1, 0), color);
        quad(at(a, y0, 0), at(b, y0, 0), at(b, y0, thick), at(a, y0, thick), color);
        quad(at(a, y0, 0), at(a, y0, thick), at(a, y1, thick), at(a, y1, 0), color);
        quad(at(b, y0, thick), at(b, y0, 0), at(b, y1, 0), at(b, y1, thick), color);
      };
      plank(0, base, long, base + 0.28, beam, TIMBER);
      plank(0, top - 0.25, long, top, beam, TIMBER);
      const bays = Math.round(long / 1.9);
      for (let i = 0; i <= bays; i++) {
        const x = (i / bays) * (long - 0.24);
        plank(x, base + 0.28, x + 0.24, top - 0.25, beam, TIMBER);
        if (i === bays) break;
        const next = ((i + 1) / bays) * (long - 0.24);
        plank(x + 0.5, base + 1.05, next - 0.26, base + 2.25, 0.04, GLASS);
        plank(x + 0.4, base + 0.93, next - 0.16, base + 1.05, beam + 0.03, TIMBER);
        if (level === 0) {
          const middle = (x + 0.24 + next) / 2;
          plank(middle - 0.03, base + 1.05, middle + 0.03, base + 2.25, 0.07, TIMBER);
          for (const y of [1.45, 1.85]) plank(x + 0.5, base + y - 0.025, next - 0.26, base + y + 0.025, 0.07, TIMBER);
        }
      }
    };
    face(uw * 2, (a, y, t) => [a - uw, y, ud + t]);
    face(uw * 2, (a, y, t) => [uw - a, y, -ud - t]);
    face(ud * 2, (a, y, t) => [uw + t, y, ud - a]);
    face(ud * 2, (a, y, t) => [-uw - t, y, a - ud]);
    // A hipped roof: four slopes to a ridge.
    const rw = uw + eaves,
      rd = ud + eaves,
      ridge = rw - rd * 0.8,
      peak = top + rise,
      under = top - 0.15;
    const slopes = [
      [
        [-rw, under, rd],
        [rw, under, rd],
        [ridge, peak, 0],
        [-ridge, peak, 0]
      ],
      [
        [rw, under, -rd],
        [-rw, under, -rd],
        [-ridge, peak, 0],
        [ridge, peak, 0]
      ],
      [
        [rw, under, rd],
        [rw, under, -rd],
        [ridge, peak, 0],
        [ridge, peak, 0]
      ],
      [
        [-rw, under, -rd],
        [-rw, under, rd],
        [-ridge, peak, 0],
        [-ridge, peak, 0]
      ]
    ];
    quad([-rw, under, -rd], [rw, under, -rd], [rw, under, rd], [-rw, under, rd], TIMBER);
    for (const [a, b, c, e] of slopes) {
      const mix = (p, q, t) => p.map((value, i) => value + (q[i] - value) * t),
        rows = [22, 9, 1][level],
        lift = level === 2 ? 0 : 0.06;
      const across = b.map((value, i) => value - a[i]),
        slant = mix(e, a, 0).map((value, i) => value - a[i]);
      const n = [
          across[1] * slant[2] - across[2] * slant[1],
          across[2] * slant[0] - across[0] * slant[2],
          across[0] * slant[1] - across[1] * slant[0]
        ],
        size = Math.hypot(...n),
        up = n.map(value => (value / size) * lift);
      for (let row = 0; row < rows; row++) {
        const t0 = row / rows,
          t1 = Math.min(1, (row + 1.12) / rows),
          l0 = mix(a, e, t0),
          r0 = mix(b, c, t0),
          l1 = mix(a, e, t1),
          r1 = mix(b, c, t1),
          long = Math.hypot(...r0.map((value, i) => value - l0[i])),
          many = level === 0 ? Math.max(1, Math.round(long / 0.34)) : 1;
        for (let i = 0; i < many; i++) {
          const color = level === 0 ? shade(TILE, 0.45) : TILE,
            raise = p => p.map((value, k) => value + up[k] * (level === 0 ? 0.8 + ((i * 7 + row * 3) % 5) * 0.1 : 1));
          const p0 = raise(mix(l0, r0, i / many)),
            p1 = raise(mix(l0, r0, (i + 1) / many)),
            p2 = mix(l1, r1, (i + 1) / many),
            p3 = mix(l1, r1, i / many);
          quad(p0, p1, p2, p3, color);
          // The edge of the row, which throws the line of shadow that makes tiles read as tiles.
          if (level < 2) quad(mix(l0, r0, i / many), mix(l0, r0, (i + 1) / many), p1, p0, color);
        }
      }
    }
    block(uw * 0.45, top + 0.6, -0.9, uw * 0.45 + 0.9, peak + (level < 2 ? 0.9 : 1.05), -0.1, STONE);
    if (level < 2) block(uw * 0.45 - 0.1, peak + 0.9, -1, uw * 0.45 + 1, peak + 1.05, 0, STONE);
    const geometry = W.createGeometry3D({ positions, normals, colors, indices });
    return { geometry, material: undefined };
  });
  const material = W.createStandardMaterial3D({ vertexColors: true, roughness: 0.88 });
  for (const level of levels) level.material = material;
  return { height: base + upper + rise + 1.05, levels };
}
