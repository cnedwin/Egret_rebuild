// SPDX-License-Identifier: Apache-2.0
// Matrices of the old skeletons: positions in pixels, Y down, angles in radians. A matrix is [a, b, c, d, tx, ty].

const TAU = Math.PI * 2;
/** The short way round. Exactly half a turn goes the positive way, whichever sign it was written with. */
export const wrapAngle = a => {
  a %= TAU;
  return a > Math.PI ? a - TAU : a <= -Math.PI ? a + TAU : a;
};
export const multiply = (p, l) => [
  p[0] * l[0] + p[2] * l[1],
  p[1] * l[0] + p[3] * l[1],
  p[0] * l[2] + p[2] * l[3],
  p[1] * l[2] + p[3] * l[3],
  p[0] * l[4] + p[2] * l[5] + p[4],
  p[1] * l[4] + p[3] * l[5] + p[5]
];
export const invert = m => {
  const d = m[0] * m[3] - m[1] * m[2];
  if (!d) return [0, 0, 0, 0, 0, 0];
  const a = m[3] / d,
    b = -m[1] / d,
    c = -m[2] / d,
    e = m[0] / d;
  return [a, b, c, e, -(a * m[4] + c * m[5]), -(b * m[4] + e * m[5])];
};
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** A transform has x, y, rotation (of its x axis), skew (extra turn of its y axis), sx, sy. */
export const toMatrix = t => {
  const r = t.rotation,
    q = t.rotation + t.skew;
  return [Math.cos(r) * t.sx, Math.sin(r) * t.sx, -Math.sin(q) * t.sy, Math.cos(q) * t.sy, t.x, t.y];
};
/** The rotation the runtime reads back from a matrix: that of its x axis. */
export const turnOf = m => Math.atan2(m[1], m[0]);
