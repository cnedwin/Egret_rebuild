// SPDX-License-Identifier: Apache-2.0
// Writes RGBA pixels as a PNG, for the pictures of a model saved as a file. The core has no canvas to ask for one, so
// the file (PNG), its zlib stream (RFC 1950) and the deflate compression inside (RFC 1951) are written here from the
// published formats. It aims at small files for the pictures games make in code, flat colours, patterns and noise,
// within a second for a large one: the fewest channels that keep every pixel, a palette for up to 256 colours, the
// filter of each row that leaves the least to say, matches found through hash chains, and a code made for each block.
import { World3DError } from './core3D.js';

// ---- bits -----------------------------------------------------------------------
/** A growing run of bytes, written bit by bit from the lowest bit up, as deflate stores numbers. */
class BitWriter {
  bytes = new Uint8Array(4096);
  length = 0;
  #hold = 0;
  #held = 0;
  /** Makes room for `extra` bytes more. */
  reserve(extra: number): void {
    if (this.length + extra <= this.bytes.length) return;
    const grown = new Uint8Array(Math.max(this.length + extra, this.bytes.length * 2));
    grown.set(this.bytes.subarray(0, this.length));
    this.bytes = grown;
  }
  /** The lowest `count` bits of `value`, at most 16 at a time. */
  bits(value: number, count: number): void {
    this.#hold |= value << this.#held;
    this.#held += count;
    if (this.#held < 8) return;
    this.reserve(3);
    while (this.#held >= 8) {
      this.bytes[this.length++] = this.#hold & 255;
      this.#hold >>>= 8;
      this.#held -= 8;
    }
  }
  /** Fills the last byte with zeros. */
  align(): void {
    if (this.#held > 0) this.bits(0, 8 - this.#held);
  }
  append(source: Uint8Array): void {
    this.reserve(source.length);
    this.bytes.set(source, this.length);
    this.length += source.length;
  }
}

// ---- prefix codes ---------------------------------------------------------------
interface Package {
  readonly weight: number;
  readonly symbol: number;
  readonly left?: Package;
  readonly right?: Package;
}

/**
 * The lengths of the shortest prefix code for symbols used `counts` times, none longer than `limit`: package-merge.
 * Two symbols are the least a whole code can have, so a second one is given a length when only one is used.
 */
function codeLengths(counts: ArrayLike<number>, limit: number): Uint8Array {
  const lengths = new Uint8Array(counts.length),
    leaves: Package[] = [];
  for (let symbol = 0; symbol < counts.length; symbol++)
    if (counts[symbol]! > 0) leaves.push({ weight: counts[symbol]!, symbol });
  for (let symbol = 0; leaves.length < 2; symbol++) if (counts[symbol] === 0) leaves.push({ weight: 0, symbol });
  leaves.sort((a, b) => a.weight - b.weight || a.symbol - b.symbol);
  let row: Package[] = leaves;
  for (let level = 1; level < limit; level++) {
    // Pairs of the row below stand beside the symbols again, lightest first.
    const next: Package[] = [];
    let leaf = 0;
    for (let i = 0; i + 1 < row.length; i += 2) {
      const left = row[i]!,
        right = row[i + 1]!,
        weight = left.weight + right.weight;
      while (leaf < leaves.length && leaves[leaf]!.weight <= weight) next.push(leaves[leaf++]!);
      next.push({ weight, symbol: -1, left, right });
    }
    while (leaf < leaves.length) next.push(leaves[leaf++]!);
    row = next;
  }
  // A symbol is one bit longer for every package taken that holds it.
  const take = (part: Package): void => {
    if (part.left === undefined) lengths[part.symbol]!++;
    else {
      take(part.left);
      take(part.right!);
    }
  };
  for (let i = 0; i < 2 * leaves.length - 2; i++) take(row[i]!);
  return lengths;
}

/** The codes of a canonical prefix code by its lengths, their bits turned round because deflate sends them high first. */
function codesOf(lengths: Uint8Array): Uint16Array {
  const codes = new Uint16Array(lengths.length);
  let code = 0;
  for (let length = 1; length < 16; length++) {
    for (let symbol = 0; symbol < lengths.length; symbol++) {
      if (lengths[symbol] !== length) continue;
      let turned = 0;
      for (let bit = 0; bit < length; bit++) if (code & (1 << bit)) turned |= 1 << (length - 1 - bit);
      codes[symbol] = turned;
      code++;
    }
    code <<= 1;
  }
  return codes;
}

// ---- deflate --------------------------------------------------------------------
const WINDOW = 32768;
const LONGEST = 258;
/** A match this long is taken without looking for a longer one. */
const LONG_ENOUGH = 128;
/** How many earlier places are tried for each byte. */
const TRIES = 48;
/** A match of three bytes further back than this takes more bits to say than the bytes do. */
const FAR_FOR_THREE = 4096;
/** Literals and matches in a block: enough to pay for the block's own code. */
const BLOCK = 32768;
const END = 256;
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** The symbol of a match length, the bits that follow it and their value: lengths double their step every four. */
function lengthSymbol(length: number): readonly [symbol: number, extra: number, value: number] {
  if (length === LONGEST) return [285, 0, 0];
  const n = length - 3;
  if (n < 8) return [257 + n, 0, 0];
  const extra = 29 - Math.clz32(n);
  return [257 + 4 * extra + (n >> extra), extra, n & ((1 << extra) - 1)];
}
const LENGTHS = Array.from({ length: LONGEST + 1 }, (_, length) => (length < 3 ? undefined : lengthSymbol(length)));

/** The bits that follow the symbol of a distance: distances double their step every two. */
function distanceExtra(distance: number): number {
  return distance < 5 ? 0 : 30 - Math.clz32(distance - 1);
}
function distanceSymbol(distance: number, extra: number): number {
  return distance < 5 ? distance - 1 : 2 * extra + ((distance - 1) >> extra);
}

const FIXED_LITERALS = Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
const FIXED_DISTANCES = new Uint8Array(30).fill(5);

/** The code lengths of a block's two codes as deflate stores them: runs of one length and of zeros are counted. */
function packLengths(lengths: Uint8Array): (readonly [symbol: number, extra: number, value: number])[] {
  const out: (readonly [number, number, number])[] = [];
  for (let i = 0; i < lengths.length; ) {
    const length = lengths[i]!;
    let run = 1;
    while (i + run < lengths.length && lengths[i + run] === length) run++;
    i += run;
    if (length !== 0) {
      out.push([length, 0, 0]);
      run--;
    }
    while (run >= 3) {
      const take = Math.min(run, length !== 0 ? 6 : 138);
      out.push(length !== 0 ? [16, 2, take - 3] : take < 11 ? [17, 3, take - 3] : [18, 7, take - 11]);
      run -= take;
    }
    for (; run > 0; run--) out.push([length, 0, 0]);
  }
  return out;
}

/** Writes one block of literals (below 256) and matches (length << 16 | distance), in the form that takes least. */
function writeBlock(out: BitWriter, tokens: Uint32Array, count: number, covered: Uint8Array, final: boolean): void {
  const literalCounts = new Uint32Array(286),
    distanceCounts = new Uint32Array(30);
  let extraBits = 0;
  literalCounts[END] = 1;
  for (let i = 0; i < count; i++) {
    const token = tokens[i]!;
    if (token < 256) literalCounts[token]!++;
    else {
      const [symbol, extra] = LENGTHS[token >>> 16]!,
        distance = token & 0xffff,
        more = distanceExtra(distance);
      literalCounts[symbol]!++;
      distanceCounts[distanceSymbol(distance, more)]!++;
      extraBits += extra + more;
    }
  }
  let literals = codeLengths(literalCounts, 15),
    distances = codeLengths(distanceCounts, 15);
  let literalEnd = 286,
    distanceEnd = 30;
  while (literalEnd > 257 && literals[literalEnd - 1] === 0) literalEnd--;
  while (distanceEnd > 1 && distances[distanceEnd - 1] === 0) distanceEnd--;
  const both = new Uint8Array(literalEnd + distanceEnd);
  both.set(literals.subarray(0, literalEnd));
  both.set(distances.subarray(0, distanceEnd), literalEnd);
  const packed = packLengths(both),
    packedCounts = new Uint32Array(19);
  for (const [symbol] of packed) packedCounts[symbol]!++;
  const packedLengths = codeLengths(packedCounts, 7),
    packedCodes = codesOf(packedLengths);
  let orderEnd = 19;
  while (orderEnd > 4 && packedLengths[CODE_ORDER[orderEnd - 1]!] === 0) orderEnd--;
  const size = (literalLengths: Uint8Array, distanceLengths: Uint8Array): number => {
    let bits = extraBits;
    for (let i = 0; i < 286; i++) bits += literalCounts[i]! * literalLengths[i]!;
    for (let i = 0; i < 30; i++) bits += distanceCounts[i]! * distanceLengths[i]!;
    return bits;
  };
  let own = 14 + 3 * orderEnd + size(literals, distances);
  for (const [symbol, extra] of packed) own += packedLengths[symbol]! + extra;
  const fixed = size(FIXED_LITERALS, FIXED_DISTANCES),
    stored = (covered.length + 5 * Math.ceil(covered.length / 65535)) * 8;
  if (stored < Math.min(own, fixed) && covered.length > 0) {
    // Bytes no code makes shorter are stored as they are, at most 65,535 at a time.
    for (let at = 0; at < covered.length; at += 65535) {
      const part = covered.subarray(at, at + 65535);
      out.bits(final && at + part.length === covered.length ? 1 : 0, 3);
      out.align();
      out.bits(part.length, 16);
      out.bits(part.length ^ 0xffff, 16);
      out.append(part);
    }
    return;
  }
  out.bits(final ? 1 : 0, 1);
  if (fixed <= own) {
    out.bits(1, 2);
    literals = FIXED_LITERALS;
    distances = FIXED_DISTANCES;
  } else {
    out.bits(2, 2);
    out.bits(literalEnd - 257, 5);
    out.bits(distanceEnd - 1, 5);
    out.bits(orderEnd - 4, 4);
    for (let i = 0; i < orderEnd; i++) out.bits(packedLengths[CODE_ORDER[i]!]!, 3);
    for (const [symbol, extra, value] of packed) {
      out.bits(packedCodes[symbol]!, packedLengths[symbol]!);
      if (extra > 0) out.bits(value, extra);
    }
  }
  const literalCodes = codesOf(literals),
    distanceCodes = codesOf(distances);
  for (let i = 0; i < count; i++) {
    const token = tokens[i]!;
    if (token < 256) {
      out.bits(literalCodes[token]!, literals[token]!);
      continue;
    }
    const [symbol, extra, value] = LENGTHS[token >>> 16]!,
      distance = token & 0xffff,
      more = distanceExtra(distance),
      place = distanceSymbol(distance, more);
    out.bits(literalCodes[symbol]!, literals[symbol]!);
    if (extra > 0) out.bits(value, extra);
    out.bits(distanceCodes[place]!, distances[place]!);
    if (more > 0) out.bits((distance - 1) & ((1 << more) - 1), more);
  }
  out.bits(literalCodes[END]!, literals[END]!);
}

/** `data` as a zlib stream. */
export function deflate3D(data: Uint8Array): Uint8Array {
  const out = new BitWriter(),
    size = data.length,
    tokens = new Uint32Array(BLOCK),
    // The newest place each hash of three bytes was seen, and the place before each place of the window.
    newest = new Int32Array(WINDOW).fill(-1),
    before = new Int32Array(WINDOW);
  out.bits(0x78, 8);
  out.bits(0x9c, 8);
  let count = 0,
    covered = 0,
    written = 0;
  const flush = (final: boolean): void => {
    writeBlock(out, tokens, count, data.subarray(written, covered), final);
    written = covered;
    count = 0;
  };
  const say = (token: number, bytes: number): void => {
    if (count === BLOCK) flush(false);
    tokens[count++] = token;
    covered += bytes;
  };
  const remember = (at: number): number => {
    if (at + 2 >= size) return -1;
    const hash = Math.imul((data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!, 0x9e3779b1) >>> 17,
      last = newest[hash]!;
    before[at & (WINDOW - 1)] = last;
    newest[hash] = at;
    return last;
  };
  // A match is held back one byte: if a longer one starts at the next byte, this byte is said by itself instead.
  let heldLength = 0,
    heldDistance = 0;
  for (let at = 0; at < size; ) {
    let place = remember(at),
      length = 2,
      distance = 0;
    const most = Math.min(LONGEST, size - at);
    if (heldLength < LONG_ENOUGH) {
      if (heldLength > length) length = heldLength;
      for (let tries = TRIES; tries > 0 && place >= 0 && at - place < WINDOW && length < most; tries--) {
        // Most places fail at the byte that would make the match longer, so that one is looked at first.
        if (data[place + length] === data[at + length] && data[place] === data[at]) {
          let same = 1;
          while (same < most && data[place + same] === data[at + same]) same++;
          if (same > length && (same > 3 || at - place <= FAR_FOR_THREE)) {
            length = same;
            distance = at - place;
            if (length >= LONG_ENOUGH) break;
          }
        }
        const older = before[place & (WINDOW - 1)]!;
        if (older >= place) break;
        place = older;
      }
    }
    if (heldLength > 2 && distance === 0) {
      say((heldLength << 16) | heldDistance, heldLength);
      const next = at - 1 + heldLength;
      for (at++; at < next; at++) remember(at);
      heldLength = 0;
      continue;
    }
    if (at > covered) say(data[at - 1]!, 1);
    heldLength = distance > 0 ? length : 0;
    heldDistance = distance;
    at++;
  }
  if (covered < size) say(data[size - 1]!, 1);
  flush(true);
  out.align();
  let a = 1,
    b = 0;
  for (let i = 0; i < size; ) {
    // The sums stay below 2^32 for this many bytes.
    const end = Math.min(size, i + 3800);
    for (; i < end; i++) {
      a += data[i]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  out.bits(b >> 8, 8);
  out.bits(b & 255, 8);
  out.bits(a >> 8, 8);
  out.bits(a & 255, 8);
  return out.bytes.subarray(0, out.length);
}

// ---- PNG ------------------------------------------------------------------------
let crcTable: Uint32Array | undefined;
/** The CRC-32 of PNG chunks. */
export function crc32Of3D(bytes: Uint8Array): number {
  if (crcTable === undefined) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]!) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Rows of `stride` bytes, each behind the number of the filter that leaves the smallest differences in it. */
function filterRows(rows: Uint8Array, stride: number, height: number, pixel: number): Uint8Array {
  const out = new Uint8Array(height * (stride + 1)),
    trial = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const from = y * stride,
      to = y * (stride + 1);
    let best = Infinity;
    for (let filter = 0; filter < 5; filter++) {
      let sum = 0;
      for (let x = 0; x < stride && sum < best; x++) {
        const left = x >= pixel ? rows[from + x - pixel]! : 0,
          up = y > 0 ? rows[from + x - stride]! : 0;
        let guess = 0;
        if (filter === 1) guess = left;
        else if (filter === 2) guess = up;
        else if (filter === 3) guess = (left + up) >> 1;
        else if (filter === 4) {
          const corner = x >= pixel && y > 0 ? rows[from + x - stride - pixel]! : 0,
            toLeft = Math.abs(up - corner),
            toUp = Math.abs(left - corner),
            toCorner = Math.abs(left + up - 2 * corner);
          guess = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
        }
        const rest = (rows[from + x]! - guess) & 255;
        trial[x] = rest;
        sum += rest < 128 ? rest : 256 - rest;
      }
      if (sum < best) {
        best = sum;
        out[to] = filter;
        out.set(trial, to + 1);
      }
    }
  }
  return out;
}

/** RGBA rows, top row first, as the bytes of a PNG that holds the same pixels. */
export function encodePng3D(width: number, height: number, data: Uint8Array | Uint8ClampedArray): Uint8Array {
  if (data.length !== width * height * 4 || width === 0 || height === 0)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'png pixels');
  const count = width * height,
    palette = new Map<number, number>();
  let opaque = true,
    grey = true,
    last = -1;
  for (let i = 0; i < count; i++) {
    const r = data[i * 4]!,
      g = data[i * 4 + 1]!,
      b = data[i * 4 + 2]!,
      a = data[i * 4 + 3]!,
      color = r * 16777216 + g * 65536 + b * 256 + a;
    if (color === last) continue;
    last = color;
    if (a !== 255) opaque = false;
    if (r !== g || g !== b) grey = false;
    if (palette.size <= 256 && !palette.has(color)) palette.set(color, palette.size);
  }
  // Colour type 0 is grey, 2 colour, 4 grey with alpha, 6 colour with alpha.
  const channels = (grey ? 1 : 3) + (opaque ? 0 : 1),
    stride = width * channels,
    rows = new Uint8Array(stride * height);
  for (let i = 0, o = 0; i < count; i++) {
    rows[o++] = data[i * 4]!;
    if (!grey) {
      rows[o++] = data[i * 4 + 1]!;
      rows[o++] = data[i * 4 + 2]!;
    }
    if (!opaque) rows[o++] = data[i * 4 + 3]!;
  }
  let pixels = deflate3D(filterRows(rows, stride, height, channels)),
    colorType = (grey ? 0 : 2) + (opaque ? 0 : 4);
  const extra: [type: string, bytes: Uint8Array][] = [];
  if (palette.size <= 256 && channels > 1) {
    // Few colours: each pixel is the number of its colour, unfiltered because neighbouring numbers say nothing. The
    // colours that are not opaque come first, so that their alphas make the shortest list.
    const colors = [...palette.keys()].sort((p, q) => (p % 256) - (q % 256) || p - q),
      table = new Uint8Array(colors.length * 3),
      alphas = new Uint8Array(colors.filter(color => color % 256 !== 255).length),
      numbers = new Uint8Array(height * (width + 1));
    colors.forEach((color, i) => {
      palette.set(color, i);
      table[i * 3] = color / 16777216;
      table[i * 3 + 1] = (color / 65536) & 255;
      table[i * 3 + 2] = (color / 256) & 255;
      if (i < alphas.length) alphas[i] = color % 256;
    });
    let number = 0;
    last = -1;
    for (let i = 0; i < count; i++) {
      const color = data[i * 4]! * 16777216 + data[i * 4 + 1]! * 65536 + data[i * 4 + 2]! * 256 + data[i * 4 + 3]!;
      if (color !== last) number = palette.get((last = color))!;
      numbers[i + Math.floor(i / width) + 1] = number;
    }
    const indexed = deflate3D(numbers);
    if (indexed.length + table.length + alphas.length + 24 < pixels.length) {
      pixels = indexed;
      colorType = 3;
      extra.push(['PLTE', table]);
      if (alphas.length > 0) extra.push(['tRNS', alphas]);
    }
  }
  const header = new Uint8Array(13),
    headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  header[8] = 8;
  header[9] = colorType;
  const chunks: [string, Uint8Array][] = [['IHDR', header], ...extra, ['IDAT', pixels], ['IEND', new Uint8Array(0)]];
  const out = new Uint8Array(chunks.reduce((sum, [, bytes]) => sum + bytes.length + 12, 8)),
    view = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let at = 8;
  for (const [type, bytes] of chunks) {
    view.setUint32(at, bytes.length);
    for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i);
    out.set(bytes, at + 8);
    view.setUint32(at + 8 + bytes.length, crc32Of3D(out.subarray(at + 4, at + 8 + bytes.length)));
    at += bytes.length + 12;
  }
  return out;
}
