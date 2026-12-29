// SPDX-License-Identifier: Apache-2.0
// Forty different 4096 x 4096 stone textures without a file: a few 512 x 512 slabs are drawn and encoded once, and
// every texture is its own order of them. `slabTexture` answers the reads that a server would answer.
import { encodeBc1, encodeBc5 } from './blocks.mjs';

const SLAB = 512;
const GRID = 8;
export const EDGE = SLAB * GRID;
const LEVELS = Math.log2(EDGE) + 1;
/** The smallest level of a slab that still fills a block, 4 x 4. */
const SLAB_LEVELS = Math.log2(SLAB) - 1;

/** Heights of one slab with a groove around it, which lets any two lie side by side. */
function heights(random) {
  const lattice = Float32Array.from({ length: 64 * 64 }, random),
    out = new Float32Array(SLAB * SLAB),
    soft = t => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const x0 = Math.floor(x),
      y0 = Math.floor(y),
      u = soft(x - x0),
      v = soft(y - y0),
      at = (i, j) => lattice[((y0 + j) & 63) * 64 + ((x0 + i) & 63)];
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  const lean = [random() - 0.5, random() - 0.5];
  for (let y = 0; y < SLAB; y++)
    for (let x = 0; x < SLAB; x++) {
      const chip = 9 * noise(x / 40, y / 40) + 4 * noise(x / 9, y / 9),
        edge = Math.min(x, y, SLAB - 1 - x, SLAB - 1 - y) - 6 - chip,
        top = soft(Math.min(1, Math.max(0, edge / 14)));
      let rough = 0;
      for (let size = 48, weight = 6; size > 1.5; size /= 2.1, weight /= 1.7)
        rough += (noise(x / size + size, y / size) - 0.5) * weight;
      // Pits, as in weathered stone.
      const pit = Math.max(0, noise(x / 12 + 11, y / 12 + 5) - 0.72) * 15;
      out[y * SLAB + x] =
        top * (16 + rough - pit + (lean[0] * x + lean[1] * y) / 40) + (1 - top) * noise(x / 3, y / 3) * 2;
    }
  return out;
}

function halve({ data, edge }) {
  const half = edge / 2,
    out = new Float32Array(half * half * 3);
  for (let y = 0; y < half; y++)
    for (let x = 0; x < half; x++)
      for (let c = 0; c < 3; c++) {
        const at = (y * 2 * edge + x * 2) * 3 + c;
        out[(y * half + x) * 3 + c] = (data[at] + data[at + 3] + data[at + edge * 3] + data[at + edge * 3 + 3]) / 4;
      }
  return { data: out, edge: half };
}
/** Every level of a slab, encoded. */
function levelsOf(data, encode) {
  const out = [];
  for (let level = { data, edge: SLAB }; out.length < SLAB_LEVELS; level = halve(level))
    out.push(encode(level.data, level.edge));
  return out;
}

function normals(height) {
  const out = new Float32Array(SLAB * SLAB * 3),
    wrap = value => (value + SLAB) % SLAB;
  for (let y = 0; y < SLAB; y++)
    for (let x = 0; x < SLAB; x++) {
      // Green points up the picture, as the engine reads normal maps.
      const dx = (height[y * SLAB + wrap(x - 1)] - height[y * SLAB + wrap(x + 1)]) * 0.35,
        dy = (height[wrap(y + 1) * SLAB + x] - height[wrap(y - 1) * SLAB + x]) * 0.35,
        length = Math.hypot(dx, dy, 1);
      out.set([dx / length, dy / length, 1 / length], (y * SLAB + x) * 3);
    }
  return out;
}
/** Colours in linear light: darker in the grooves and pits, with a tint of its own for each slab. */
function colours(height, base, random) {
  const out = new Float32Array(SLAB * SLAB * 3),
    tone = 0.75 + random() * 0.45,
    warm = (random() - 0.5) * 0.16;
  for (let i = 0; i < SLAB * SLAB; i++) {
    const depth = Math.min(1.25, Math.max(0.12, (height[i] - 2) / 15)),
      grain = 0.9 + random() * 0.2;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = base[c] * tone * depth * grain * (1 + (1 - c) * warm);
  }
  return out;
}

/** Shapes and stones: `shapes` slabs in each of the `stones`, three linear colours each. */
export function drawSlabs(seeded, stones, shapes = 5) {
  const all = Array.from({ length: shapes }, (_, i) => heights(seeded(100 + i)));
  return {
    normal: all.map(height => levelsOf(normals(height), encodeBc5)),
    colour: stones.map((stone, s) =>
      all.map((height, i) => levelsOf(colours(height, stone, seeded(500 + s * 50 + i)), encodeBc1))
    )
  };
}

/** The header of a KTX2 file with every level of an EDGE x EDGE picture, smallest first. */
function header(vkFormat, blockBytes) {
  const dfd = 80 + LEVELS * 24,
    start = 1024,
    levels = [],
    bytes = new Uint8Array(start),
    view = new DataView(bytes.buffer),
    put = (at, ...words) => words.forEach((word, i) => view.setUint32(at + i * 4, word, true));
  let end = start;
  for (let level = LEVELS - 1; level >= 0; level--) {
    const length = Math.ceil((EDGE >> level) / 4) ** 2 * blockBytes;
    levels[level] = { offset: end, length };
    end += length;
  }
  bytes.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  put(12, vkFormat, 1, EDGE, EDGE, 0, 0, 1, LEVELS, 0, dfd, 28, 0, 0);
  levels.forEach(({ offset, length }, i) => put(80 + i * 24, offset, 0, length, 0, length, 0));
  put(dfd, 28, 0, 2 | (24 << 16));
  const srgb = vkFormat === 134;
  bytes.set([srgb ? 128 : 132, 1, srgb ? 2 : 1, 0, 3, 3, 0, 0, blockBytes], dfd + 12);
  return { bytes, levels };
}

/**
 * A reader of one texture: `slabs` in an order drawn from `random`. Large levels are put together a little at a time,
 * so that a read does not hold up a frame, as a read from a server would not.
 */
export function slabTexture(slabs, kind, random) {
  const blockBytes = kind === 'normal' ? 16 : 8,
    order = Uint8Array.from({ length: GRID * GRID }, () => Math.floor(random() * slabs.length)),
    { bytes, levels } = header(kind === 'normal' ? 141 : 134, blockBytes);
  const compose = async (level, signal) => {
    const edge = EDGE >> level,
      columns = Math.ceil(edge / 4),
      out = new Uint8Array(levels[level].length);
    // The levels under one block a slab repeat a slab's last block.
    const step = Math.max(1, (SLAB >> level) >> 2),
      from = Math.min(level, SLAB_LEVELS - 1);
    for (let row = 0; row < columns; row++) {
      const y = Math.min(GRID - 1, Math.floor((row * GRID) / columns));
      for (let column = 0; column < columns; column += step) {
        const x = Math.min(GRID - 1, Math.floor((column * GRID) / columns)),
          start = (row % step) * step * blockBytes;
        out.set(
          slabs[order[y * GRID + x]][from].subarray(start, start + step * blockBytes),
          (row * columns + column) * blockBytes
        );
      }
      if (row % 64 === 63 && columns > 256) {
        await new Promise(done => setTimeout(done, 1));
        if (signal?.aborted) throw new Error('stopped');
      }
    }
    return out;
  };
  return async (offset, length, signal) => {
    const out = new Uint8Array(length);
    if (offset < bytes.length) out.set(bytes.subarray(offset, offset + length));
    for (let level = 0; level < LEVELS; level++) {
      const { offset: at, length: size } = levels[level],
        from = Math.max(at, offset),
        to = Math.min(at + size, offset + length);
      if (from >= to) continue;
      const data = await compose(level, signal);
      out.set(data.subarray(from - at, to - at), from - offset);
    }
    return out;
  };
}
