// SPDX-License-Identifier: Apache-2.0
/**
 * Reads and writes PNG pictures as RGBA, eight bits a channel: enough to cut an atlas into the pictures that it was
 * made of. It reads every kind of PNG, those with a palette, of one channel, of 16 bits and interlaced ones included.
 */
import { crc32, deflateSync, inflateSync, constants } from 'node:zlib';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
/** What says how the numbers of a picture are to be seen. A picture that is cut out of it keeps them. */
const COLOUR = ['iCCP', 'sRGB', 'gAMA', 'cHRM'];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The passes of an interlaced picture: where each begins and how far apart its dots are. */
const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2]
];

/** @returns `{ width, height, data, colour }`: `data` holds RGBA, and `colour` the chunks that `encodePng` takes. */
export function decodePng(bytes) {
  const file = Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength);
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('This is no PNG picture.');
  let header, palette, clear;
  const parts = [],
    colour = [];
  for (let at = 8; at + 8 <= file.length; ) {
    const length = file.readUInt32BE(at),
      type = file.toString('latin1', at + 4, at + 8),
      data = file.subarray(at + 8, at + 8 + length);
    at += 12 + length;
    if (type === 'IHDR') header = data;
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') clear = data;
    else if (type === 'IDAT') parts.push(data);
    else if (COLOUR.includes(type)) colour.push([type, data]);
    else if (type === 'IEND') break;
  }
  if (!header || !parts.length) throw new Error('The PNG picture is cut short.');
  const width = header.readUInt32BE(0),
    height = header.readUInt32BE(4),
    [depth, kind, , , interlaced] = header.subarray(8, 13),
    channels = CHANNELS[kind];
  if (!channels || !width || !height || width * height > 2 ** 28)
    throw new Error('The PNG picture has no size or no known kind.');
  const raw = inflateSync(Buffer.concat(parts), { finishFlush: constants.Z_SYNC_FLUSH }),
    data = Buffer.alloc(width * height * 4),
    bits = depth * channels,
    step = Math.max(1, bits >> 3),
    most = 2 ** depth - 1;
  let at = 0;
  for (const [left, top, across, down] of interlaced ? PASSES : [[0, 0, 1, 1]]) {
    const wide = Math.ceil((width - left) / across),
      high = Math.ceil((height - top) / down),
      size = Math.ceil((wide * bits) / 8);
    if (wide <= 0 || high <= 0) continue;
    let above = Buffer.alloc(size);
    for (let row = 0; row < high && at < raw.length; row++) {
      const filter = raw[at++],
        line = Buffer.alloc(size);
      raw.copy(line, 0, at, at + size);
      at += size;
      unfilter(line, above, filter, step);
      above = line;
      for (let column = 0; column < wide; column++) {
        const to = ((top + row * down) * width + left + column * across) * 4,
          sample = index => {
            const n = column * channels + index;
            if (depth === 8) return line[n];
            if (depth === 16) return line.readUInt16BE(n * 2);
            return (line[(n * depth) >> 3] >> (8 - depth - ((n * depth) & 7))) & most;
          },
          eight = value => (depth === 8 ? value : depth === 16 ? value >> 8 : Math.round((value * 255) / most));
        if (kind === 3) {
          const n = sample(0);
          data[to] = palette?.[n * 3] ?? 0;
          data[to + 1] = palette?.[n * 3 + 1] ?? 0;
          data[to + 2] = palette?.[n * 3 + 2] ?? 0;
          data[to + 3] = clear?.[n] ?? 255;
        } else if (channels <= 2) {
          const grey = sample(0);
          data[to] = data[to + 1] = data[to + 2] = eight(grey);
          data[to + 3] = channels === 2 ? eight(sample(1)) : clear && grey === clear.readUInt16BE(0) ? 0 : 255;
        } else {
          const [red, green, blue] = [sample(0), sample(1), sample(2)];
          data[to] = eight(red);
          data[to + 1] = eight(green);
          data[to + 2] = eight(blue);
          const isClear =
            clear && red === clear.readUInt16BE(0) && green === clear.readUInt16BE(2) && blue === clear.readUInt16BE(4);
          data[to + 3] = channels === 4 ? eight(sample(3)) : isClear ? 0 : 255;
        }
      }
    }
  }
  return { width, height, data, colour };
}

function unfilter(line, above, filter, step) {
  for (let i = 0; i < line.length; i++) {
    const left = i >= step ? line[i - step] : 0,
      up = above[i],
      corner = i >= step ? above[i - step] : 0;
    if (filter === 1) line[i] += left;
    else if (filter === 2) line[i] += up;
    else if (filter === 3) line[i] += (left + up) >> 1;
    else if (filter === 4) line[i] += paeth(left, up, corner);
  }
}
function paeth(left, up, corner) {
  const guess = left + up - corner,
    [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

function chunk(type, data) {
  const made = Buffer.alloc(12 + data.length);
  made.writeUInt32BE(data.length);
  made.write(type, 4, 'latin1');
  data.copy(made, 8);
  made.writeUInt32BE(crc32(made.subarray(4, 8 + data.length)), 8 + data.length);
  return made;
}

/** Writes RGBA as a PNG picture, without its fourth channel where every dot is solid. */
export function encodePng({ width, height, data, colour = [] }) {
  let solid = true;
  for (let i = 3; solid && i < data.length; i += 4) solid = data[i] === 255;
  const step = solid ? 3 : 4,
    size = width * step,
    lines = Buffer.alloc((size + 1) * height);
  let above = Buffer.alloc(size);
  const tried = [Buffer.alloc(size), Buffer.alloc(size), Buffer.alloc(size)];
  for (let row = 0; row < height; row++) {
    const line = Buffer.alloc(size);
    for (let column = 0; column < width; column++)
      for (let channel = 0; channel < step; channel++)
        line[column * step + channel] = data[(row * width + column) * 4 + channel];
    // The filter whose bytes are the smallest presses best.
    let best = 0,
      least = Infinity;
    [1, 2, 4].forEach((filter, index) => {
      const made = tried[index];
      let sum = 0;
      for (let i = 0; i < size; i++) {
        const left = i >= step ? line[i - step] : 0,
          up = above[i],
          corner = i >= step ? above[i - step] : 0;
        made[i] = line[i] - (filter === 1 ? left : filter === 2 ? up : paeth(left, up, corner));
        sum += made[i] < 128 ? made[i] : 256 - made[i];
      }
      if (sum < least) (least = sum), (best = index);
    });
    lines[row * (size + 1)] = [1, 2, 4][best];
    tried[best].copy(lines, row * (size + 1) + 1);
    above = line;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = solid ? 2 : 6;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    ...colour.map(([type, bytes]) => chunk(type, bytes)),
    chunk('IDAT', deflateSync(lines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/** A picture of `width` by `height`, with a part of another laid in it at a place. What lies outside of either is left out. */
export function cutPicture(from, { x, y, width, height, toX = 0, toY = 0, fullWidth = width, fullHeight = height }) {
  const data = Buffer.alloc(fullWidth * fullHeight * 4);
  for (let row = 0; row < height; row++) {
    if (y + row < 0 || y + row >= from.height || toY + row < 0 || toY + row >= fullHeight) continue;
    const start = Math.max(0, -x, -toX),
      end = Math.min(width, from.width - x, fullWidth - toX);
    if (end <= start) continue;
    from.data.copy(
      data,
      ((toY + row) * fullWidth + toX + start) * 4,
      ((y + row) * from.width + x + start) * 4,
      ((y + row) * from.width + x + end) * 4
    );
  }
  return { width: fullWidth, height: fullHeight, data, colour: from.colour };
}
