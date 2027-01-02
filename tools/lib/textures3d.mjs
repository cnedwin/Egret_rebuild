// SPDX-License-Identifier: Apache-2.0
// Pictures for World3D as KTX2 files a desktop graphics card reads as they are: normal maps in BC5, light above 1 in
// BC6H and colours in BC7, each with every smaller level and the smallest stored first, so that a level can be read by
// itself. BC5 is encoded here, by fitting the two end values of each block by least squares. BC6H and BC7 blocks come
// from the Basis Universal 2.50 build in third-party/, through its UASTC and UASTC HDR 4x4 formats.
import { loadBasisModules } from '../content/ktx2.mjs';

/** Edge of the tiles handed to Basis Universal. Blocks do not depend on their neighbours, so tiles join unseen. */
const TILE = 1024;

export function toHalf(value) {
  if (!(value > 0)) return 0;
  if (value >= 65504) return 0x7bff;
  const exponent = Math.floor(Math.log2(value));
  if (exponent < -14) return Math.round(value * 2 ** 24);
  const rounded = Math.round((value / 2 ** exponent) * 1024);
  return rounded === 2048 ? (exponent + 16) << 10 : ((exponent + 15) << 10) | (rounded - 1024);
}
export function fromHalf(half) {
  const exponent = (half >> 10) & 31,
    fraction = half & 1023;
  return exponent === 0 ? fraction * 2 ** -24 : (1 + fraction / 1024) * 2 ** (exponent - 15);
}
const srgbToLinear = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const linearToSrgb = value => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const SRGB = Float32Array.from({ length: 256 }, (_, value) => srgbToLinear(value / 255));

/** Turns rows over, for textures whose V = 0 is the bottom row. */
export function flipRows(data, width, height, channels) {
  const out = new data.constructor(data.length),
    row = width * channels;
  for (let y = 0; y < height; y++) out.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  return out;
}

/** Half the size, each texel the mean of the area it covers; an odd side weighs three texels. */
export function halve(data, width, height, channels) {
  const w = Math.max(1, width >> 1),
    h = Math.max(1, height >> 1),
    out = new Float32Array(w * h * channels);
  if (width % 2 === 0 && height % 2 === 0) {
    const row = width * channels;
    for (let y = 0, o = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const at = (y * 2 * width + x * 2) * channels;
        for (let c = 0; c < channels; c++, o++)
          out[o] = (data[at + c] + data[at + channels + c] + data[at + row + c] + data[at + row + channels + c]) * 0.25;
      }
    return { data: out, width: w, height: h };
  }
  const spans = (from, to) =>
    Array.from({ length: to }, (_, i) => {
      const start = (i * from) / to,
        end = ((i + 1) * from) / to,
        parts = [];
      for (let k = Math.floor(start); k < end - 1e-9; k++)
        parts.push([k, (Math.min(end, k + 1) - Math.max(start, k)) / (end - start)]);
      return parts;
    });
  const across = spans(width, w),
    down = spans(height, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (const [sy, wy] of down[y])
        for (const [sx, wx] of across[x])
          for (let c = 0; c < channels; c++)
            out[(y * w + x) * channels + c] += data[(sy * width + sx) * channels + c] * wy * wx;
  return { data: out, width: w, height: h };
}

/** Every level of `base`, largest first; `mend` may correct each smaller level, such as the length of its normals. */
function chain(base, channels, mend = () => {}) {
  const levels = [base];
  while (levels.at(-1).width > 1 || levels.at(-1).height > 1) {
    const { data, width, height } = levels.at(-1),
      next = halve(data, width, height, channels);
    mend(next.data);
    levels.push(next);
  }
  return levels;
}

/** Directions of a normal map's texels, three numbers each, from its RGBA8 pixels. The third channel is worked out. */
export function normalsOf(pixels, width, height, invertY = false) {
  const data = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    let x = pixels[i * 4] / 127.5 - 1,
      y = pixels[i * 4 + 1] / 127.5 - 1;
    if (invertY) y = -y;
    const long = Math.hypot(x, y);
    if (long > 1) {
      x /= long;
      y /= long;
    }
    data[i * 3] = x;
    data[i * 3 + 1] = y;
    data[i * 3 + 2] = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  }
  return { data, width, height };
}
function unit(data) {
  for (let i = 0; i < data.length; i += 3) {
    const long = Math.hypot(data[i], data[i + 1], data[i + 2]);
    // Directions that cancel out leave a flat surface.
    if (long > 1e-6) for (let c = 0; c < 3; c++) data[i + c] /= long;
    else {
      data[i] = data[i + 1] = 0;
      data[i + 2] = 1;
    }
  }
}
export const normalChain = base => chain(base, 3, unit);

const weights = Float64Array.from([1, 0, 6 / 7, 5 / 7, 4 / 7, 3 / 7, 2 / 7, 1 / 7]);
const chosen = new Uint8Array(16),
  best = new Uint8Array(16);
/** Picks the nearest of the eight values between `a` and `b` (a > b) for each texel, and gives the squared error. */
function assign(values, a, b, picks) {
  const scale = 7 / (a - b);
  let error = 0;
  for (let i = 0; i < 16; i++) {
    const step = Math.min(7, Math.max(0, Math.round((a - values[i]) * scale))),
      off = values[i] - (a - step / scale);
    picks[i] = step === 0 ? 0 : step === 7 ? 1 : step + 1;
    error += off * off;
  }
  return error;
}
/** Writes one channel's 4 x 4 values, 0 to 255 with fractions, as an 8-byte block. */
export function encodeBc4Block(values, out, at) {
  let low = values[0],
    high = values[0];
  for (let i = 1; i < 16; i++) {
    if (values[i] < low) low = values[i];
    if (values[i] > high) high = values[i];
  }
  let a = Math.min(255, Math.ceil(high)),
    b = Math.max(0, Math.floor(low));
  if (a === b) {
    if (a < 255) a++;
    else b--;
  }
  let error = assign(values, a, b, best);
  // The end values that fit the picks best, then new picks for them, until nothing is gained.
  for (let round = 0; round < 4 && error > 1e-6; round++) {
    let aa = 0,
      ab = 0,
      bb = 0,
      av = 0,
      bv = 0;
    for (let i = 0; i < 16; i++) {
      const w = weights[best[i]],
        u = 1 - w;
      aa += w * w;
      ab += w * u;
      bb += u * u;
      av += w * values[i];
      bv += u * values[i];
    }
    const det = aa * bb - ab * ab;
    if (Math.abs(det) < 1e-9) break;
    const na = Math.min(255, Math.max(0, Math.round((av * bb - bv * ab) / det))),
      nb = Math.min(255, Math.max(0, Math.round((bv * aa - av * ab) / det)));
    if (na <= nb || (na === a && nb === b)) break;
    const found = assign(values, na, nb, chosen);
    if (found >= error) break;
    error = found;
    a = na;
    b = nb;
    best.set(chosen);
  }
  // Rounding both ends apart from each other can miss the best pair by one.
  for (let moved = true; moved && error > 1e-6; ) {
    moved = false;
    for (const [da, db] of NEIGHBOURS) {
      const na = a + da,
        nb = b + db;
      if (na > 255 || nb < 0 || na <= nb) continue;
      const found = assign(values, na, nb, chosen);
      if (found < error - 1e-9) {
        error = found;
        a = na;
        b = nb;
        best.set(chosen);
        moved = true;
        break;
      }
    }
  }
  out[at] = a;
  out[at + 1] = b;
  for (let half = 0; half < 2; half++) {
    let bits = 0;
    for (let i = 7; i >= 0; i--) bits = (bits << 3) | best[half * 8 + i];
    out[at + 2 + half * 3] = bits & 255;
    out[at + 3 + half * 3] = (bits >> 8) & 255;
    out[at + 4 + half * 3] = (bits >> 16) & 255;
  }
}
const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];
/** BC5 blocks of a level of directions. Texels past an edge repeat the last one. */
export function encodeBc5({ data, width, height }) {
  const columns = Math.ceil(width / 4),
    rows = Math.ceil(height / 4),
    out = new Uint8Array(columns * rows * 16),
    red = new Float64Array(16),
    green = new Float64Array(16);
  for (let by = 0, at = 0; by < rows; by++)
    for (let bx = 0; bx < columns; bx++, at += 16) {
      for (let i = 0; i < 16; i++) {
        const o = (Math.min(height - 1, by * 4 + (i >> 2)) * width + Math.min(width - 1, bx * 4 + (i & 3))) * 3;
        red[i] = (data[o] + 1) * 127.5;
        green[i] = (data[o + 1] + 1) * 127.5;
      }
      encodeBc4Block(red, out, at);
      encodeBc4Block(green, out, at + 8);
    }
  return out;
}

/** Levels of a colour picture as RGBA8, halved in linear light and weighted by alpha when it is sRGB. */
export function colorChain(pixels, width, height, srgb, { alphaCutoff, orm = false } = {}) {
  if (alphaCutoff !== undefined && (!(alphaCutoff > 0 && alphaCutoff <= 1) || typeof alphaCutoff !== 'number' || orm))
    throw new TypeError('alphaCutoff needs a mask threshold in (0, 1] and a colour map');
  if (orm && srgb) throw new TypeError('ORM is linear');
  const base = new Float32Array(pixels.length);
  let opaque = true;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) opaque = false;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = srgb ? pixels[i + 3] / 255 : 1;
    for (let c = 0; c < 3; c++) base[i + c] = (srgb ? SRGB[pixels[i + c]] : pixels[i + c] / 255) * alpha;
    // In glTF ORM the green channel is perceptual roughness. Average its squared value
    // (microfacet width) across the complete footprint. R, B and A remain linear.
    if (orm) base[i + 1] *= base[i + 1];
    base[i + 3] = pixels[i + 3] / 255;
  }
  const coverage = alphaCutoff === undefined ? undefined : maskCoverage(pixels, alphaCutoff);
  return chain({ data: base, width, height }, 4).map((level, number) => {
    if (number === 0) return { data: Uint8Array.from(pixels), width, height, opaque };
    const out = new Uint8Array(level.data.length);
    for (let i = 0; i < out.length; i += 4) {
      const alpha = level.data[i + 3];
      for (let c = 0; c < 3; c++) {
        const value = srgb ? (alpha > 0 ? level.data[i + c] / alpha : 0) : level.data[i + c];
        const stored = srgb ? linearToSrgb(value) : orm && c === 1 ? Math.sqrt(value) : value;
        out[i + c] = Math.round(Math.min(1, stored) * 255);
      }
      out[i + 3] = Math.round(alpha * 255);
    }
    if (coverage !== undefined && !opaque) fitCoverage(out, alphaCutoff, coverage);
    return { data: out, width: level.width, height: level.height, opaque };
  });
}
/** Share of the texel centres that survive an alpha test, before block compression. */
export function maskCoverage(pixels, cutoff) {
  const threshold = Math.ceil(cutoff * 255);
  let n = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] >= threshold) n++;
  return (n * 4) / pixels.length;
}

// Pick the nearest attainable coverage. Equal alphas stay together, including on tiny levels.
// Do not change transparent or solid texels, or feed the correction back into the next level.
function fitCoverage(data, cutoff, coverage) {
  const histogram = new Uint32Array(256);
  for (let i = 3; i < data.length; i += 4) histogram[data[i]]++;
  const threshold = Math.ceil(cutoff * 255),
    target = (coverage * data.length) / 4;
  let best = Infinity,
    pivot = threshold,
    kept = 0;
  for (let i = 255; i > 0; i--) {
    kept += histogram[i];
    const error = Math.abs(kept - target);
    if (error < best || (error === best && Math.abs(i - threshold) < Math.abs(pivot - threshold))) {
      best = error;
      pivot = i;
    }
  }
  if (pivot === threshold) return;
  for (let i = 3; i < data.length; i += 4) {
    const alpha = data[i];
    if (alpha === 0 || alpha === 255) continue;
    data[i] =
      alpha < pivot
        ? Math.floor((alpha * threshold) / pivot)
        : threshold + Math.round(((alpha - pivot) * (255 - threshold)) / (255 - pivot));
  }
}

/** Levels of linear light: three floats a texel in, half-float RGBA out. */
export function lightChain(data, width, height) {
  const clean = Float32Array.from(data, value => (value > 0 ? Math.min(value, 65504) : 0));
  return chain({ data: clean, width, height }, 3).map(level => {
    const out = new Uint16Array(level.width * level.height * 4);
    for (let i = 0; i < level.width * level.height; i++) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = toHalf(level.data[i * 3 + c]);
      out[i * 4 + 3] = 0x3c00;
    }
    return { data: out, width: level.width, height: level.height };
  });
}

/** Blocks of a level through Basis Universal, tile by tile. `kind` is 'bc7' or 'bc6h'. */
export async function encodeWithBasis({ data, width, height }, kind, { srgb = false, effort = 1 } = {}) {
  const { encoder, transcoder } = await loadBasisModules(),
    hdr = kind === 'bc6h',
    columns = Math.ceil(width / 4),
    rows = Math.ceil(height / 4),
    out = new Uint8Array(columns * rows * 16);
  for (let top = 0; top < rows * 4; top += TILE)
    for (let left = 0; left < columns * 4; left += TILE) {
      const w = Math.min(TILE, columns * 4 - left),
        h = Math.min(TILE, rows * 4 - top),
        tile = new data.constructor(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const from = (Math.min(height - 1, top + y) * width + Math.min(width - 1, left + x)) * 4,
            to = (y * w + x) * 4;
          for (let c = 0; c < 4; c++) tile[to + c] = data[from + c];
        }
      const blocks = encodeTile(encoder.instance, transcoder.instance, tile, w, h, hdr, srgb, effort),
        stride = (w / 4) * 16;
      for (let y = 0; y < h / 4; y++)
        out.set(blocks.subarray(y * stride, (y + 1) * stride), ((top / 4 + y) * columns + left / 4) * 16);
    }
  return out;
}
function encodeTile(encoder, transcoder, pixels, width, height, hdr, srgb, effort) {
  const work = new encoder.BasisEncoder(),
    bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    file = new Uint8Array(width * height * 2 + 65536);
  let size;
  try {
    // The slice types are RGBA8 for colours and RGBA half floats for light, both 0.
    const taken = hdr
      ? work.setSliceSourceImageHDR(0, bytes, width, height, 0, false)
      : work.setSliceSourceImage(0, bytes, width, height, 0);
    if (!taken) throw new Error('Basis Universal refused a ' + width + ' x ' + height + ' tile');
    if (hdr) {
      work.setHDR(true);
      work.setUASTCHDRQualityLevel(effort);
    } else {
      work.setUASTC(true);
      work.setPackUASTCFlags(effort);
      work.setSRGBOptions(srgb);
    }
    work.setCreateKTX2File(true);
    work.setKTX2UASTCSupercompression(false);
    work.setMipGen(false);
    size = work.encode(file);
    if (!size) throw new Error('Basis Universal encoded nothing for a ' + width + ' x ' + height + ' tile');
  } finally {
    work.delete();
  }
  const ktx = new transcoder.KTX2File(file.slice(0, size)),
    target = hdr ? 22 : 6; // cTFBC6H and cTFBC7_RGBA
  try {
    if (!ktx.isValid() || !ktx.startTranscoding()) throw new Error('Basis Universal could not read its own file');
    const blocks = new Uint8Array(ktx.getImageTranscodedSizeInBytes(0, 0, 0, target));
    if (!ktx.transcodeImage(blocks, 0, 0, 0, target, 0, -1, -1)) throw new Error('Basis Universal transcoding failed');
    return blocks;
  } finally {
    ktx.close();
    ktx.delete();
  }
}

const VK = { 'bc5': 141, 'bc6h': 143, 'bc7': 145, 'bc7-srgb': 146 };
/** The KTX2 file of `levels`, each the stored bytes of one level, largest first; faces of a cube follow each other. */
export function writeKtx2(format, width, height, levels, faces = 1) {
  const vkFormat = VK[format];
  if (!vkFormat) throw new Error('No KTX2 format ' + format);
  // Basic data format descriptor, as the Khronos Data Format Specification 1.3 lays it out.
  const samples = {
    'bc5': [
      [0, 63, 0, 0, 0xffffffff],
      [64, 63, 1, 0, 0xffffffff]
    ],
    // A float sample whose limits are 0 and 1.0.
    'bc6h': [[0, 127, 0x80, 0, 0x3f800000]]
  }[format] ?? [[0, 127, 0, 0, 0xffffffff]];
  const dfdLength = 28 + samples.length * 16,
    writer = new TextEncoder().encode('KTXwriter\0Egret encode-textures3d\0'),
    kvdLength = Math.ceil((4 + writer.length) / 4) * 4,
    index = 80 + levels.length * 24,
    kvd = index + dfdLength;
  let end = Math.ceil((kvd + kvdLength) / 16) * 16;
  const offsets = [];
  for (let level = levels.length - 1; level >= 0; level--) {
    offsets[level] = end;
    end = Math.ceil((end + levels[level].byteLength) / 16) * 16;
  }
  const bytes = new Uint8Array(offsets[0] + levels[0].byteLength),
    view = new DataView(bytes.buffer),
    put = (at, ...words) => words.forEach((word, i) => view.setUint32(at + i * 4, word, true));
  bytes.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  put(12, vkFormat, 1, width, height, 0, 0, faces, levels.length, 0, index, dfdLength, kvd, kvdLength);
  levels.forEach((level, i) => {
    const at = 80 + i * 24;
    view.setBigUint64(at, BigInt(offsets[i]), true);
    view.setBigUint64(at + 8, BigInt(level.byteLength), true);
    view.setBigUint64(at + 16, BigInt(level.byteLength), true);
    bytes.set(level, offsets[i]);
  });
  const model = { 'bc5': 132, 'bc6h': 133 }[format] ?? 134;
  put(index, dfdLength, 0, 2 | ((dfdLength - 4) << 16));
  // Colour model, BT.709 primaries, transfer function (1 linear, 2 sRGB), no flags; blocks of 4 x 4 in 16 bytes.
  bytes.set([model, 1, format === 'bc7-srgb' ? 2 : 1, 0, 3, 3, 0, 0, 16], index + 12);
  samples.forEach(([offset, length, channel, low, high], i) =>
    put(index + 28 + i * 16, offset | (length << 16) | (channel << 24), 0, low, high)
  );
  put(kvd, writer.length);
  bytes.set(writer, kvd + 4);
  return bytes;
}

/** A normal map in BC5 with every smaller level. `pixels` are RGBA8; blue is not read. */
export function encodeNormalMap(pixels, width, height, { invertY = false } = {}) {
  const levels = normalChain(normalsOf(pixels, width, height, invertY));
  return writeKtx2('bc5', width, height, levels.map(encodeBc5));
}
/** Colours in BC7 with every smaller level. */
export async function encodeColorMap(pixels, width, height, { srgb = true, effort = 1, alphaCutoff, orm } = {}) {
  const levels = [];
  for (const level of colorChain(pixels, width, height, srgb, { alphaCutoff, orm }))
    levels.push(await encodeWithBasis(level, 'bc7', { srgb, effort }));
  return writeKtx2(srgb ? 'bc7-srgb' : 'bc7', width, height, levels);
}
/** Linear light in BC6H with every smaller level. `data` holds three floats a texel. */
export async function encodeLightMap(data, width, height, { effort = 1 } = {}) {
  const levels = [];
  for (const level of lightChain(data, width, height)) levels.push(await encodeWithBasis(level, 'bc6h', { effort }));
  return writeKtx2('bc6h', width, height, levels);
}
/** The six faces of a panorama in linear light, in the engine's order and turn. */
export function cubeFaces(data, width, height, edge) {
  // Directions as `createCubeTextureFromEquirect3D` lays the faces out: across, down and out of each face.
  const layout = [
    (s, t) => [1, -t, -s],
    (s, t) => [-1, -t, s],
    (s, t) => [s, 1, t],
    (s, t) => [s, -1, -t],
    (s, t) => [s, -t, 1],
    (s, t) => [-s, -t, -1]
  ];
  // Enough readings of a large panorama to cover what a texel of the face takes in.
  const readings = Math.min(8, Math.max(1, Math.round(width / (4 * edge))));
  return layout.map(direction => {
    const out = new Float32Array(edge * edge * 3);
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++)
        for (let j = 0; j < readings; j++)
          for (let i = 0; i < readings; i++) {
            const [dx, dy, dz] = direction(
                ((x + (i + 0.5) / readings) / edge) * 2 - 1,
                ((y + (j + 0.5) / readings) / edge) * 2 - 1
              ),
              u = (Math.atan2(dx, -dz) / (Math.PI * 2) + 0.5) * width - 0.5,
              v = (Math.acos(dy / Math.hypot(dx, dy, dz)) / Math.PI) * height - 0.5,
              x0 = Math.floor(u),
              y0 = Math.floor(v);
            for (let k = 0; k < 4; k++) {
              const column = (x0 + (k & 1) + width) % width,
                row = Math.min(height - 1, Math.max(0, y0 + (k >> 1))),
                share = (k & 1 ? u - x0 : 1 - u + x0) * (k >> 1 ? v - y0 : 1 - v + y0);
              for (let c = 0; c < 3; c++)
                out[(y * edge + x) * 3 + c] += (data[(row * width + column) * 3 + c] * share) / readings ** 2;
            }
          }
    return out;
  });
}
/** A panorama as a BC6H cube map with every smaller level. */
export async function encodeLightCube(data, width, height, edge, { effort = 1 } = {}) {
  const faces = [];
  for (const face of cubeFaces(data, width, height, edge)) {
    const levels = [];
    for (const level of lightChain(face, edge, edge)) levels.push(await encodeWithBasis(level, 'bc6h', { effort }));
    faces.push(levels);
  }
  const levels = faces[0].map((_, level) => {
    const joined = new Uint8Array(faces[0][level].byteLength * 6);
    faces.forEach((face, i) => joined.set(face[level], i * face[level].byteLength));
    return joined;
  });
  return writeKtx2('bc6h', edge, edge, levels, 6);
}
