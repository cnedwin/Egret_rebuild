// SPDX-License-Identifier: Apache-2.0
// Every picture of the texture pressure page, painted from its name with a fixed seed, so that no large file is kept
// and two runs, on two engines, are given the same bytes. Runs in Node; the page fetches what it paints here.
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

export const SEED = 7050;

/** A small generator of numbers from 0 to 1 (mulberry32), the same on every computer. */
export function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value = (value + Math.imul(value ^ (value >>> 7), value | 61)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
/** The seed of one picture: the seed of the page and the letters of the name. */
function seedOf(name) {
  let hash = SEED;
  for (const letter of name) hash = (Math.imul(hash, 31) + letter.charCodeAt(0)) >>> 0;
  return hash;
}
const byte = value => (value < 0 ? 0 : value > 255 ? 255 : value | 0);

/** A sheet of square cells, each a round figure with a soft edge on nothing: opaque, clear and half-clear texels. */
function figures(name, edge, cell) {
  const pixels = new Uint8Array(edge * edge * 4),
    next = random(seedOf(name)),
    across = edge / cell,
    middle = cell / 2,
    outer = cell * 0.46;
  for (let row = 0; row < across; row++)
    for (let column = 0; column < across; column++) {
      const red = 60 + next() * 180,
        green = 60 + next() * 180,
        blue = 60 + next() * 180,
        ring = cell * (0.06 + next() * 0.08),
        turn = next() * 6;
      for (let y = 0; y < cell; y++) {
        let at = ((row * cell + y) * edge + column * cell) * 4;
        for (let x = 0; x < cell; x++, at += 4) {
          const dx = x + 0.5 - middle,
            dy = y + 0.5 - middle,
            distance = Math.sqrt(dx * dx + dy * dy);
          if (distance >= outer) continue;
          const shade = (Math.floor(distance / ring + turn) & 1 ? 0.72 : 1) * ((x ^ y) & 16 ? 0.9 : 1);
          pixels[at] = byte(red * shade);
          pixels[at + 1] = byte(green * shade);
          pixels[at + 2] = byte(blue * shade);
          pixels[at + 3] = byte(((outer - distance) / 3) * 255);
        }
      }
    }
  return { width: edge, height: edge, pixels };
}

/** One icon of the interface: a rounded square with a border and a mark of its own. */
function paintIcon(pixels, stride, left, top, size, next) {
  const red = 40 + next() * 200,
    green = 40 + next() * 200,
    blue = 40 + next() * 200,
    mark = 1 + Math.floor(next() * 6),
    lean = next() < 0.5 ? 1 : -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const inX = Math.min(x, size - 1 - x),
        inY = Math.min(y, size - 1 - y);
      if (inX + inY < 6) continue;
      const border = Math.min(inX, inY) < 3,
        glyph = ((x * lean + y * mark) & 15) < 6 && Math.min(inX, inY) > 9,
        shade = border ? 0.5 : glyph ? 1.5 : 1 - (y / size) * 0.4,
        at = ((top + y) * stride + left + x) * 4;
      pixels[at] = byte(red * shade);
      pixels[at + 1] = byte(green * shade);
      pixels[at + 2] = byte(blue * shade);
      pixels[at + 3] = inX + inY < 8 ? 128 : 255;
    }
}
function icon(name, size) {
  const pixels = new Uint8Array(size * size * 4);
  paintIcon(pixels, size, 0, 0, size, random(seedOf(name)));
  return { width: size, height: size, pixels };
}
function iconSheet(name, edge, size) {
  const pixels = new Uint8Array(edge * edge * 4),
    next = random(seedOf(name)),
    across = Math.floor(edge / size);
  for (let index = 0; index < across * across; index++)
    paintIcon(pixels, edge, (index % across) * size, Math.floor(index / across) * size, size, next);
  return { width: edge, height: edge, pixels };
}

/** Opaque ground of one zone of a map: its own colour, coarse grain, and a border, so that a wrong zone is seen. */
function ground(name, edge) {
  const pixels = new Uint8Array(edge * edge * 4),
    next = random(seedOf(name)),
    red = 50 + next() * 90,
    green = 80 + next() * 90,
    blue = 40 + next() * 80,
    grain = Float32Array.from({ length: (edge / 16) ** 2 }, () => 0.8 + next() * 0.4);
  for (let y = 0, at = 0; y < edge; y++)
    for (let x = 0; x < edge; x++, at += 4) {
      const line = Math.min(x, y, edge - 1 - x, edge - 1 - y) < 4,
        shade = line ? 0.4 : grain[(y >> 4) * (edge / 16) + (x >> 4)];
      pixels[at] = byte(red * shade);
      pixels[at + 1] = byte(green * shade);
      pixels[at + 2] = byte(blue * shade);
      pixels[at + 3] = 255;
    }
  return { width: edge, height: edge, pixels };
}

/** A part of one wide view of sky and hills, the same whether it is painted whole or in pieces. */
function view(fullWidth, fullHeight, left, top, width, height) {
  const pixels = new Uint8Array(width * height * 4);
  const hills = Array.from({ length: width }, (_, x) => {
    const across = ((left + x) / fullWidth) * Math.PI * 2;
    return fullHeight * (0.55 + 0.12 * Math.sin(across * 2) + 0.05 * Math.sin(across * 7));
  });
  for (let y = 0, at = 0; y < height; y++) {
    const down = (top + y) / fullHeight;
    for (let x = 0; x < width; x++, at += 4) {
      const hill = top + y > hills[x],
        grain = (((left + x) >> 3) * 7 + ((top + y) >> 3) * 13) & 15;
      pixels[at] = byte((hill ? 40 : 90 + down * 120) + grain);
      pixels[at + 1] = byte((hill ? 110 - down * 40 : 140 + down * 60) + grain);
      pixels[at + 2] = byte((hill ? 60 : 220 - down * 30) + grain);
      pixels[at + 3] = 255;
    }
  }
  return { width, height, pixels };
}

/** A layer in front of the view: trees on nothing. */
function layer(name, width, height) {
  const pixels = new Uint8Array(width * height * 4),
    next = random(seedOf(name)),
    trees = Array.from({ length: 24 }, (_, index) => ({
      x: ((index + next()) / 24) * width,
      wide: 30 + next() * 60,
      top: height * (0.35 + next() * 0.4)
    }));
  for (const tree of trees)
    for (let y = Math.floor(tree.top); y < height; y++) {
      const half = Math.min(tree.wide, (y - tree.top) * 0.4);
      for (let x = Math.max(0, Math.floor(tree.x - half)); x < Math.min(width, tree.x + half); x++) {
        const at = (y * width + x) * 4,
          shade = 20 + (((x >> 2) ^ (y >> 3)) & 7) * 6;
        pixels[at] = shade;
        pixels[at + 1] = shade + 40;
        pixels[at + 2] = shade + 10;
        pixels[at + 3] = byte((half - Math.abs(x + 0.5 - tree.x)) * 128);
      }
    }
  return { width, height, pixels };
}

/** The picture of a name, or undefined for a name no scene uses. */
export function paint(name) {
  const [kind, first, second] = name.split('-');
  if (kind === 'dot') return { width: 1, height: 1, pixels: Uint8Array.of(255, 64, 32, 255) };
  if (kind === 'atlas' || kind === 'swell') return figures(name, 2048, 256);
  if (kind === 'skin' || kind === 'page') return figures(name, 1024, 256);
  if (kind === 'churn') return figures(name, 512, 128);
  if (kind === 'icons') return iconSheet(name, 1024, 48);
  if (kind === 'icon') return icon(name, 48);
  if (kind === 'ground') return ground(name, 1024);
  if (kind === 'fog') return ground(name, 1024);
  if (kind === 'layer') return layer(name, 2048, 1024);
  if (kind === 'view')
    return first === undefined
      ? view(4096, 2304, 0, 0, 4096, 2304)
      : view(4096, 2304, Number(first) * 2048, Number(second) * 1152, 2048, 1152);
  return undefined;
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]),
    out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
}
/** A PNG of straight RGBA pixels, every row unfiltered. */
export function encodePng({ width, height, pixels }) {
  const rows = Buffer.alloc((width * 4 + 1) * height),
    header = Buffer.alloc(13);
  for (let y = 0; y < height; y++)
    rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 6 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
/** The pixels of a PNG that `encodePng` wrote; another PNG is refused. */
export function decodePng(bytes) {
  const file = Buffer.from(bytes),
    parts = [];
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new TypeError('Not a PNG');
  let width = 0,
    height = 0;
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at),
      type = file.toString('latin1', at + 4, at + 8),
      data = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) throw new TypeError('Not a PNG of this tool');
    } else if (type === 'IDAT') parts.push(data);
    at += length + 12;
  }
  const rows = zlib.inflateSync(Buffer.concat(parts)),
    pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = y * (width * 4 + 1);
    if (rows[start] !== 0) throw new TypeError('Not a PNG of this tool');
    pixels.set(rows.subarray(start + 1, start + 1 + width * 4), y * width * 4);
  }
  return { width, height, pixels };
}
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
