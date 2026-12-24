// SPDX-License-Identifier: Apache-2.0
// The PNG of a canvas, for `toDataURL`: the engine that runs a native game has no encoder of its own.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crcOf(bytes, from, to) {
  let crc = 0xffffffff;
  for (let i = from; i < to; i++) crc = CRC[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** Bits from the lowest up, as deflate has them. */
class Bits {
  bytes = new Uint8Array(65536);
  length = 0;
  #held = 0;
  #count = 0;
  put(value, count) {
    this.#held |= value << this.#count;
    this.#count += count;
    while (this.#count >= 8) {
      if (this.length === this.bytes.length) {
        const grown = new Uint8Array(this.length * 2);
        grown.set(this.bytes);
        this.bytes = grown;
      }
      this.bytes[this.length++] = this.#held & 255;
      this.#held >>>= 8;
      this.#count -= 8;
    }
  }
  end() {
    if (this.#count) this.put(0, 8 - this.#count);
    return this.bytes.subarray(0, this.length);
  }
}
const reversed = (value, count) => {
  let result = 0;
  for (let i = 0; i < count; i++) result |= ((value >> i) & 1) << (count - 1 - i);
  return result;
};
// The fixed codes of deflate: `[code, bits]` for each byte and each kind of length, and the steps of lengths and distances.
const CODES = Array.from({ length: 288 }, (_, n) => {
  const [code, count] =
    n < 144 ? [48 + n, 8] : n < 256 ? [400 + n - 144, 9] : n < 280 ? [n - 256, 7] : [192 + n - 280, 8];
  return [reversed(code, count), count];
});
const steps = (count, first, each) => {
  const result = [];
  for (let i = 0, base = first; i < count; i++) {
    const extra = Math.max(0, Math.floor(i / each) - 1);
    result.push([base, extra]);
    base += 1 << extra;
  }
  return result;
};
const LENGTHS = [...steps(28, 3, 4), [258, 0]],
  DISTANCES = steps(30, 1, 2);
const stepOf = (table, value) => {
  let low = 0,
    high = table.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (table[middle][0] <= value) low = middle;
    else high = middle - 1;
  }
  return low;
};
const LENGTH_STEPS = Uint8Array.from({ length: 259 }, (_, length) => stepOf(LENGTHS, length));

/** Deflate with its fixed codes: what came up before is told by how far back it was. */
function deflate(bytes) {
  const out = new Bits(),
    heads = new Int32Array(32768).fill(-1),
    before = new Int32Array(32768),
    end = bytes.length,
    keyOf = i => ((bytes[i] << 10) ^ (bytes[i + 1] << 5) ^ bytes[i + 2]) & 32767;
  out.put(0x78, 8);
  out.put(0x01, 8);
  out.put(3, 3);
  const note = i => {
    if (i + 2 >= end) return;
    const key = keyOf(i);
    before[i & 32767] = heads[key];
    heads[key] = i;
  };
  for (let i = 0; i < end; ) {
    let longest = 2,
      far = 0;
    if (i + 2 < end) {
      const most = Math.min(258, end - i);
      let at = heads[keyOf(i)];
      for (let tries = 0; tries < 24 && at >= 0 && i - at <= 32768; tries++) {
        if (bytes[at + longest] === bytes[i + longest]) {
          let length = 0;
          while (length < most && bytes[at + length] === bytes[i + length]) length++;
          if (length > longest) {
            longest = length;
            far = i - at;
            if (length === most) break;
          }
        }
        const next = before[at & 32767];
        if (next >= at) break;
        at = next;
      }
    }
    if (far === 0) {
      out.put(...CODES[bytes[i]]);
      note(i++);
      continue;
    }
    const step = LENGTH_STEPS[longest],
      [base, extra] = LENGTHS[step];
    out.put(...CODES[257 + step]);
    if (extra) out.put(longest - base, extra);
    const way = stepOf(DISTANCES, far),
      [start, more] = DISTANCES[way];
    out.put(reversed(way, 5), 5);
    if (more) out.put(far - start, more);
    // The places inside a long run lead back to it as well as its start does.
    const stop = i + longest;
    for (let k = 0; i < stop; i++, k++) if (k < 32) note(i);
  }
  out.put(...CODES[256]);
  let [a, b] = [1, 0];
  for (let i = 0; i < end; ) {
    for (const stop = Math.min(end, i + 3800); i < stop; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  const packed = out.end();
  const result = new Uint8Array(packed.length + 4);
  result.set(packed);
  new DataView(result.buffer).setUint32(packed.length, ((b << 16) | a) >>> 0);
  return result;
}

/** Each row told by what differs from its neighbours, in the way that seems to leave the least. */
function filtered(data, width, height) {
  const stride = width * 4,
    result = new Uint8Array((stride + 1) * height),
    size = value => (value & 128 ? 256 - (value & 255) : value & 255);
  for (let y = 0; y < height; y++) {
    const at = y * stride,
      up = y === 0 ? undefined : at - stride;
    let [plain, sideways, down] = [0, 0, 0];
    // Every fifth byte takes the four channels by turns.
    for (let i = 4; i < stride; i += 5) {
      const value = data[at + i];
      plain += size(value);
      sideways += size(value - data[at + i - 4]);
      down += size(up === undefined ? value : value - data[up + i]);
    }
    const way = down <= sideways && down <= plain && up !== undefined ? 2 : sideways < plain ? 1 : 0;
    let to = y * (stride + 1);
    result[to++] = way;
    if (way === 0) result.set(data.subarray(at, at + stride), to);
    else {
      const back = way === 1 ? 4 : stride;
      let i = 0;
      if (way === 1) for (; i < 4; i++) result[to + i] = data[at + i];
      for (; i < stride; i++) result[to + i] = data[at + i] - data[at + i - back];
    }
  }
  return result;
}

/** The PNG file of straight RGBA pixels. */
export function encodePng({ data, width, height }) {
  const head = new Uint8Array(13),
    view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head.set([8, 6, 0, 0, 0], 8);
  const parts = [
    ['IHDR', head],
    ['IDAT', deflate(filtered(data, width, height))],
    ['IEND', new Uint8Array(0)]
  ];
  const file = new Uint8Array(8 + parts.reduce((sum, [, bytes]) => sum + bytes.length + 12, 0)),
    places = new DataView(file.buffer);
  file.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let at = 8;
  for (const [name, bytes] of parts) {
    places.setUint32(at, bytes.length);
    for (let i = 0; i < 4; i++) file[at + 4 + i] = name.charCodeAt(i);
    file.set(bytes, at + 8);
    places.setUint32(at + 8 + bytes.length, crcOf(file, at + 4, at + 8 + bytes.length));
    at += bytes.length + 12;
  }
  return file;
}
