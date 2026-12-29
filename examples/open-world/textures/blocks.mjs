// SPDX-License-Identifier: Apache-2.0
// Small, quick block encoders for pictures drawn on the page. A project encodes its files beforehand, with
// tools/encode-textures3d.mjs, which takes longer and comes closer.

/** Eight bytes for sixteen values of 0 to 255: two ends and a three-bit pick of the eight steps between them. */
function encodeBc4(values, out, at) {
  let low = 255,
    high = 0;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  low = Math.floor(low);
  high = Math.max(Math.ceil(high), low + 1);
  if (high > 255) low = (high = 255) - 1;
  out[at] = high;
  out[at + 1] = low;
  for (let half = 0; half < 2; half++) {
    let bits = 0;
    for (let i = 0; i < 8; i++) {
      // Seven steps down from the high end; the ends themselves are picks 0 and 1.
      const step = Math.min(7, Math.max(0, Math.round(((high - values[half * 8 + i]) / (high - low)) * 7)));
      bits |= (step === 0 ? 0 : step === 7 ? 1 : step + 1) << (i * 3);
    }
    out[at + 2 + half * 3] = bits;
    out[at + 3 + half * 3] = bits >> 8;
    out[at + 4 + half * 3] = bits >> 16;
  }
}

function eachBlock(edge, visit) {
  for (let y = 0, at = 0; y < edge; y += 4) for (let x = 0; x < edge; x += 4, at++) visit(x, y, at);
}

/** Directions, three floats a texel, as BC5: red and green hold the first two. */
export function encodeBc5(data, edge) {
  const out = new Uint8Array(edge * edge),
    pair = [new Float32Array(16), new Float32Array(16)];
  eachBlock(edge, (x, y, at) => {
    for (let i = 0; i < 16; i++) {
      const from = ((y + (i >> 2)) * edge + x + (i & 3)) * 3,
        length = Math.hypot(data[from], data[from + 1], data[from + 2]) || 1;
      pair[0][i] = (data[from] / length + 1) * 127.5;
      pair[1][i] = (data[from + 1] / length + 1) * 127.5;
    }
    encodeBc4(pair[0], out, at * 16);
    encodeBc4(pair[1], out, at * 16 + 8);
  });
  return out;
}

const encoded = value => {
  const v = Math.min(1, Math.max(0, value));
  return (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
};
const pack = ([r, g, b]) =>
  (Math.round((r / 255) * 31) << 11) | (Math.round((g / 255) * 63) << 5) | Math.round((b / 255) * 31);
/** Colours in linear light, three floats a texel, as BC1 in sRGB: the darkest and the lightest colour are the ends. */
export function encodeBc1(data, edge) {
  const out = new Uint8Array((edge * edge) / 2),
    texels = Array.from({ length: 16 }, () => [0, 0, 0]);
  eachBlock(edge, (x, y, at) => {
    let dark = texels[0],
      light = texels[0],
      least = Infinity,
      most = -Infinity;
    for (let i = 0; i < 16; i++) {
      const from = ((y + (i >> 2)) * edge + x + (i & 3)) * 3,
        texel = texels[i];
      for (let c = 0; c < 3; c++) texel[c] = encoded(data[from + c]);
      const sum = texel[0] + texel[1] * 2 + texel[2];
      if (sum < least) [least, dark] = [sum, texel];
      if (sum > most) [most, light] = [sum, texel];
    }
    const a = pack(light),
      b = pack(dark);
    let bits = 0;
    // Equal ends would mean another table; every pick is then the first end.
    if (a > b)
      for (let i = 0; i < 16; i++) {
        const part = (texels[i][0] + texels[i][1] * 2 + texels[i][2] - least) / (most - least || 1),
          step = Math.round((1 - part) * 3);
        bits |= [0, 2, 3, 1][step] << (i * 2);
      }
    const high = Math.max(a, b),
      low = Math.min(a, b);
    out.set([high, high >> 8, low, low >> 8, bits, bits >> 8, bits >> 16, bits >> 24], at * 8);
  });
  return out;
}
