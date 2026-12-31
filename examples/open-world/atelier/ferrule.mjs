// SPDX-License-Identifier: Apache-2.0
// Build one indexed fitting. The collision-bearing grip and blade are
// separate so the grip's radius is invariant across levels of detail.
export function swordFitting(W) {
  const p = [],
    c = [],
    indices = [];
  const gold = [0.8, 0.47, 0.15],
    rim = [1, 0.76, 0.36],
    bronze = [0.26, 0.116, 0.042];
  const jade = [0.048, 0.255, 0.192],
    deep = [0.043, 0.022, 0.019],
    glint = [0.44, 0.84, 0.65];
  const tau = 2 * Math.PI;
  function surface(rows, N, place) {
    const base = p.length / 3;
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < N; i++) {
        const angle = (tau * i) / N;
        const [x, y, z, color] = place(rows[j], Math.cos(angle), Math.sin(angle));
        p.push(0.001 * x, 0.001 * y, 0.001 * z);
        c.push(...color);
        if (!j) continue;
        const a = base + (j - 1) * N + i,
          b = a - i + ((i + 1) % N);
        indices.push(a, b, a + N, b, b + N, a + N);
      }
  }
  const lathe = (rows) => surface(rows, 24, ([z, r, tint], a, b) => [r * a, r * b, z, tint]);
  lathe([
    [-128, 0.2, deep],
    [-127, 16, gold],
    [-126, 20, rim],
    [-123, 21, bronze],
    [-120, 20, jade],
    [-115, 20, jade],
    [-114, 21, rim],
    [-111, 21, gold],
    [-109, 16, bronze],
    [-107, 14, deep],
    [-103, 14, rim],
    [-102, 12, bronze]
  ]);
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const h = sign * (78 + 6 * i);
      lathe([
        [h - 2, 12, deep],
        [h - 1, 13.7, gold],
        [h + 0.5, 13.7, rim],
        [h + 2, 12, bronze]
      ]);
    }
  }
  lathe([
    [87, 12, deep],
    [89, 14, bronze],
    [93, 14, jade],
    [94, 16, rim],
    [102, 17, gold],
    [104, 14, bronze]
  ]);
  // The quillons rise towards the point, taper at the ends and carry
  // a pale rim around a contrasting recessed central channel.
  const plan = [
    [-70, 1, 1, 124, bronze],
    [-69, 5, 5, 124, gold],
    [-65, 6, 8, 124, rim],
    [-61, 6, 7, 122, gold],
    [-60, 6, 6, 120, bronze],
    [-48, 6, 5, 114, jade],
    [-29, 8, 7, 109, jade],
    [-25, 9, 9, 109, rim],
    [-19, 11, 12, 110, gold],
    [0, 13.5, 15, 111, bronze]
  ];
  surface(
    [
      ...plan,
      ...plan
        .slice(0, -1)
        .reverse()
        .map(([y, ...tail]) => [-y, ...tail])
    ],
    16,
    ([y, w, h, z, col], a, b) => [w * a, y, z - h * b, Math.abs(b) > 0.85 ? rim : col]
  );
  lathe([
    [117, 18, bronze],
    [121, 21, rim],
    [124, 18, gold],
    [128, 16, deep],
    [130, 13, gold]
  ]);
  for (const s of [-1, 1]) {
    surface(
      [
        [10, 15, bronze],
        [13, 16, rim],
        [14, 14, gold],
        [14, 11, deep],
        [16, 10, jade],
        [19, 7, jade],
        [20, 0.1, glint]
      ],
      20,
      ([x, r, col], a, b) => [s * x, s * r * a, 111 + r * b, col]
    );
  }
  return W.createGeometry3D({ positions: p, colors: c, indices });
}
