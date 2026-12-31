// SPDX-License-Identifier: Apache-2.0
// Tangent-space relief in the authored millimetre chart. Generate once in the
// portrait worker. The chart fades out under the chin, at the scalp and behind ears.
export function epidermis(p, n, hash, fog, B, cap) {
  const h = new Float32Array(n * n),
    data = new Uint8Array(n * n * 4);
  const dx = 240 / n,
    dy = 260 / n,
    seed = p.id * 57;
  for (let j = 0; j < n; j++) {
    const y = (j + 0.5) * dy - 130;
    if (y > 81 || y < -94) continue;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * dx - 120,
        ax = Math.abs(x);
      if (ax > 74) continue;
      const a = ax - p.eye,
        m = y - p.lipY,
        u = x + 0.19 * fog(x * 0.93, y * 0.79) + seed,
        v = y + 0.27 * fog(x * 0.82, y * 0.68 - 90);
      const k = Math.floor(u),
        l = Math.floor(v);
      const pu = u - k - 0.21 - 0.58 * hash(k, l + 53),
        pv = v - l - 0.22 - 0.56 * hash(k + 31, l);
      const pore = B(pu, 0.145) * B(pv, 0.196) * hash(k - 84, l);
      const oil = B(x, 13) * B(y + 24, 16) + 0.72 * B(ax - 28, 20) * B(y + 18, 12);
      const rim = m - 0.0036 * x * x;
      const lip = cap(1 - (ax / p.lip) ** 4) * B(rim, 5.62 * p.full);
      const crease = B(a, 14) * B(y + 9 - 0.008 * a * a - 0.075 * a, 0.82);
      const upper = B(a, 14) * B(y - 9 + 0.015 * a * a - 0.105 * a, 0.61);
      const furrow = B(ax - 15 + 0.38 * (y + 35), 1.74) * B(y + 43, 10);
      const tooth = fog(x * 1.18 - 0.056 * m * x + 0.22 * Math.sin(x * 2), y * 0.19);
      const grain = (fog(u * 1.65, v * 1.88) - 0.5) * 0.018 + (fog(u * 0.54, v * 0.63) - 0.5) * 0.019;
      const relief = grain * (p.male ? 1.11 : 0.81) - pore * (0.024 + 0.037 * oil);
      const texture = relief * (1 - lip) + 0.058 * lip * (tooth - 0.5);
      h[j * n + i] =
        (texture - 0.043 * crease - 0.047 * upper - (p.male ? 0.1 : 0.061) * furrow) *
        cap((70 - ax) / 30) *
        cap((y + 94) / 15) *
        cap((81 - y) / 19);
    }
  }
  for (let i = 0, o = 0; i < h.length; i++, o += 4) {
    const tx = ((h[i - 1] || 0) - (h[i + 1] || 0)) / (2 * dx),
      ty = ((h[i - n] || 0) - (h[i + n] || 0)) / (2 * dy);
    const q = 127.5 / Math.sqrt(1 + tx * tx + ty * ty);
    data[o] = Math.round(127.5 + tx * q);
    data[o + 1] = Math.round(127.5 + ty * q);
    data[o + 2] = Math.round(127.5 + q);
    data[o + 3] = 255;
  }
  return { width: n, height: n, data };
}
