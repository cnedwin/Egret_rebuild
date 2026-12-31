// SPDX-License-Identifier: Apache-2.0
// Comb coordinates are shared by the pigment and the specular shift map.
// Both fields follow the material's real, skinned UV tangents. Never bake
// a particular view or lamp into the hair.
const { floor, imul, sin } = Math;
function noise(i, n) {
  let k = imul((((i % n) + n) % n) + 327, 0x9e3779b1);
  k = imul(k ^ (k >>> 16), 0x7feb352d);
  return ((k ^ (k >>> 15)) >>> 0) / 4294967296;
}
function fibres(n) {
  // Only 321 distinct hash values feed the two maps. Cache one period
  // and pad both ends by ceil(.00502 * 215) for the comb deflection.
  const row = Float64Array.from({ length: n + 5 }, (_, i) => noise(i - 2, n));
  return (u) => {
    const x = u * n,
      i = floor(x),
      t = x - i;
    return row[i + 2] + (row[i + 3] - row[i + 2]) * t * t * (3 - 2 * t);
  };
}
const broad = fibres(23),
  middle = fibres(83),
  thin = fibres(215);
function comb(u, v) {
  const a = u * Math.PI * 2;
  const x = u + 0.0031 * sin(4.8 * v + a) + 0.0014 * sin(7.6 * v + 5 * a) + 0.00052 * sin(13 * v + 12 * a);
  return [broad(x), middle(x), thin(x)];
}
export function threads(u, v) {
  const [lock, group, fine] = comb(u, v);
  const value = 0.164 + 0.24 * lock + 0.34 * group + 0.629 * fine;
  return [value * (1 - 0.079 * fine), value * 0.987, value * (1 + 0.102 * fine)];
}
export function strandMap(u, v) {
  const [lock, group, fine] = comb(u, v);
  return [0.02 + 0.23 * lock + 0.33 * group + 0.4 * fine, 0.32 + 0.32 * group + 0.36 * fine, 1];
}
export const hairFinish = {
  stylization: 0.182,
  flatten: 0.704,
  contour: 0.142,
  rim: 0.245,
  rimWidth: 0.125,
  highlight: 1,
  highlightColor: [0.85, 0.827, 0.87],
  roughness: 0.526,
  secondary: 0.407,
  secondaryColor: [0.86, 0.64, 0.56],
  secondaryRoughness: 0.644,
  shiftVariation: 0.273,
  highlightShift: 0.088,
  secondaryShift: -0.154,
  translucency: 0.202
};
