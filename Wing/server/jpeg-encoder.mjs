// SPDX-License-Identifier: Apache-2.0
/**
 * A baseline JPEG encoder (ITU-T T.81), for the pictures Wing hands an agent: a playtest's screenshots and the game's
 * style picture, which Codex keeps in its session's log every time it is shown one. Written for Wing from the standard:
 * the example quantization and Huffman tables of its Annex K, colour as YCbCr without subsampling, quality scaled as
 * the Independent JPEG Group's library scales it. Node has no JPEG encoder and Wing takes no native module.
 */

/** The order of a block's coefficients in the stream: `ZIGZAG[i]` is the place in the block of the `i`-th. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47,
  55, 62, 63
];

/** The example quantization tables of Annex K, in the block's own order: luminance, then chrominance. */
const LUMA_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51,
  87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99
];
const CHROMA_QUANT = [
  17,
  18,
  24,
  47,
  99,
  99,
  99,
  99,
  18,
  21,
  26,
  66,
  99,
  99,
  99,
  99,
  24,
  26,
  56,
  99,
  99,
  99,
  99,
  99,
  47,
  66,
  99,
  99,
  99,
  99,
  99,
  99,
  ...new Array(32).fill(99)
];

/** The example Huffman tables of Annex K: how many codes of each length 1 to 16, then the values in order. */
const DC_LUMA = {
  bits: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
  values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};
const DC_CHROMA = {
  bits: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
  values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};
const AC_LUMA = {
  bits: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
  values: [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14,
    0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09,
    0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a,
    0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65,
    0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88,
    0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9,
    0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca,
    0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
    0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa
  ]
};
const AC_CHROMA = {
  bits: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
  values: [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32,
    0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16,
    0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39,
    0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64,
    0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86,
    0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
    0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8,
    0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
    0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa
  ]
};

/** The code of each value of a Huffman table, as `[code, length]`, assigned in order of length (Annex C). */
function huffmanCodes({ bits, values }) {
  const codes = new Map();
  let code = 0;
  let at = 0;
  for (let length = 1; length <= 16; length++) {
    for (let count = 0; count < bits[length - 1]; count++) codes.set(values[at++], [code++, length]);
    code <<= 1;
  }
  return codes;
}

/** A quantization table scaled for `quality` (1 to 100), as the IJG library scales it. */
function scaledTable(base, quality) {
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  const scale = q < 50 ? 5000 / q : 200 - q * 2;
  return base.map(value => Math.max(1, Math.min(255, Math.floor((value * scale + 50) / 100))));
}

/** `COS[x * 8 + u]`: the cosine of the forward DCT, with the scale of `u`'s term. */
const COS = new Float64Array(64);
for (let x = 0; x < 8; x++) {
  for (let u = 0; u < 8; u++) {
    COS[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * 0.5;
  }
}

/** The 2D DCT of an 8×8 block, rows then columns, into `out`. */
function forwardDct(block, out, scratch) {
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * COS[x * 8 + u];
      scratch[y * 8 + u] = sum;
    }
  }
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) sum += scratch[y * 8 + u] * COS[y * 8 + v];
      out[v * 8 + u] = sum;
    }
  }
}

/** Writes bits into bytes, with a zero after every 0xFF byte of the entropy-coded data. */
class BitWriter {
  constructor() {
    this.bytes = [];
    this.buffer = 0;
    this.count = 0;
  }

  write(value, length) {
    for (let bit = length - 1; bit >= 0; bit--) {
      this.buffer = (this.buffer << 1) | ((value >> bit) & 1);
      if (++this.count === 8) {
        this.bytes.push(this.buffer);
        if (this.buffer === 0xff) this.bytes.push(0);
        this.buffer = 0;
        this.count = 0;
      }
    }
  }

  /** Pads the last byte with ones, as the standard asks. */
  flush() {
    if (this.count) this.write((1 << (8 - this.count)) - 1, 8 - this.count);
  }
}

/** How many bits a coefficient's magnitude takes (its category), and the bits that say it. */
function category(value) {
  const magnitude = Math.abs(value);
  let size = 0;
  while (magnitude >> size) size++;
  return [size, value < 0 ? value + (1 << size) - 1 : value];
}

/**
 * Encodes RGBA pixels (`rgba`, `width` × `height`, row by row) as a baseline JPEG of `quality` 1 to 100, its alpha laid
 * over `background` (white by default). Returns the file's bytes.
 */
export function encodeRgbaToJpeg(width, height, rgba, quality = 80, background = [255, 255, 255]) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 65535 ||
    height > 65535
  ) {
    throw new RangeError(`A JPEG is 1 to 65535 pixels a side, not ${width} × ${height}`);
  }
  const tables = [scaledTable(LUMA_QUANT, quality), scaledTable(CHROMA_QUANT, quality)];
  const huffman = {
    dc: [huffmanCodes(DC_LUMA), huffmanCodes(DC_CHROMA)],
    ac: [huffmanCodes(AC_LUMA), huffmanCodes(AC_CHROMA)]
  };
  // The three planes, each pixel laid over the background.
  const planes = [new Float32Array(width * height), new Float32Array(width * height), new Float32Array(width * height)];
  for (let at = 0, pixel = 0; pixel < width * height; pixel++, at += 4) {
    const alpha = rgba[at + 3] / 255;
    const r = rgba[at] * alpha + background[0] * (1 - alpha);
    const g = rgba[at + 1] * alpha + background[1] * (1 - alpha);
    const b = rgba[at + 2] * alpha + background[2] * (1 - alpha);
    planes[0][pixel] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
    planes[1][pixel] = -0.168736 * r - 0.331264 * g + 0.5 * b;
    planes[2][pixel] = 0.5 * r - 0.418688 * g - 0.081312 * b;
  }
  const writer = new BitWriter();
  const block = new Float64Array(64);
  const coefficients = new Float64Array(64);
  const scratch = new Float64Array(64);
  const quantized = new Int32Array(64);
  const previous = [0, 0, 0];
  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) {
      for (let component = 0; component < 3; component++) {
        // A block past the picture's edge repeats its last row and column.
        const plane = planes[component];
        for (let y = 0; y < 8; y++) {
          const row = Math.min(height - 1, top + y) * width;
          for (let x = 0; x < 8; x++) block[y * 8 + x] = plane[row + Math.min(width - 1, left + x)];
        }
        forwardDct(block, coefficients, scratch);
        const table = tables[component ? 1 : 0];
        for (let i = 0; i < 64; i++) {
          const place = ZIGZAG[i];
          quantized[i] = Math.round(coefficients[place] / table[place]);
        }
        // The DC coefficient as its difference from the block before, of the same component.
        const dc = huffman.dc[component ? 1 : 0];
        const ac = huffman.ac[component ? 1 : 0];
        const [size, bits] = category(quantized[0] - previous[component]);
        previous[component] = quantized[0];
        writer.write(...dc.get(size));
        if (size) writer.write(bits, size);
        let last = 63;
        while (last > 0 && quantized[last] === 0) last--;
        let zeros = 0;
        for (let i = 1; i <= last; i++) {
          if (quantized[i] === 0) {
            zeros++;
            continue;
          }
          while (zeros > 15) {
            writer.write(...ac.get(0xf0));
            zeros -= 16;
          }
          const [acSize, acBits] = category(quantized[i]);
          writer.write(...ac.get((zeros << 4) | acSize));
          writer.write(acBits, acSize);
          zeros = 0;
        }
        if (last < 63) writer.write(...ac.get(0x00));
      }
    }
  }
  writer.flush();

  const head = [];
  const word = value => head.push((value >> 8) & 0xff, value & 0xff);
  const segment = (marker, body) => {
    head.push(0xff, marker);
    word(body.length + 2);
    head.push(...body);
  };
  head.push(0xff, 0xd8);
  // JFIF 1.01, no density, no thumbnail.
  segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  segment(0xdb, [0, ...ZIGZAG.map(place => tables[0][place]), 1, ...ZIGZAG.map(place => tables[1][place])]);
  segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const huffmanSegment = [];
  for (const [id, table] of [
    [0x00, DC_LUMA],
    [0x10, AC_LUMA],
    [0x01, DC_CHROMA],
    [0x11, AC_CHROMA]
  ]) {
    huffmanSegment.push(id, ...table.bits, ...table.values);
  }
  segment(0xc4, huffmanSegment);
  segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  return Buffer.concat([Buffer.from(head), Buffer.from(writer.bytes), Buffer.from([0xff, 0xd9])]);
}
