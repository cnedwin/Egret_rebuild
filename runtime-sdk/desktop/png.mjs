// SPDX-License-Identifier: Apache-2.0
// The PNG files the desktop tools read and write. decodePng and encodePng
// handle the 8-bit RGBA files of the host's own screenshots, browser
// readbacks and difference images; readPng reads a PNG of any standard kind,
// such as a game's icon, into 8-bit RGBA.
import {readFileSync, writeFileSync} from 'node:fs';
import {crc32, deflateSync, inflateSync} from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Decode an 8-bit RGBA, non-interlaced PNG file into {width, height, pixels}. */
export function decodePng(file) {
  const bytes = readFileSync(file);
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG file');
  let width = 0, height = 0;
  const data = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('Expected 8-bit RGBA PNG');
    } else if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * 4, pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? pixels[y * stride + x - 4] : 0, b = y ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y ? pixels[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      pixels[y * stride + x] = (row[x] + predictor) & 255;
    }
  }
  return {width, height, pixels};
}

// Samples per pixel of each colour type, and the bit depths it may have.
const KINDS = new Map([[0, [1, [1, 2, 4, 8, 16]]], [2, [3, [8, 16]]], [3, [1, [1, 2, 4, 8]]], [4, [2, [8, 16]]],
  [6, [4, [8, 16]]]]);
// The seven passes of Adam7 interlacing: first column and row, then the steps.
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

/** Undo the filters of `rows` rows of `rowBytes` bytes, read from `raw` at `at`. */
function unfilter(raw, at, rows, rowBytes, step) {
  const out = Buffer.alloc(rows * rowBytes);
  for (let y = 0; y < rows; y++, at += rowBytes + 1) {
    if (at + rowBytes + 1 > raw.length) throw Error('The PNG file holds fewer rows than its header gives');
    const filter = raw[at], line = y * rowBytes;
    if (filter > 4) throw Error(`The PNG file has an unknown row filter ${filter}`);
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= step ? out[line + x - step] : 0, b = y ? out[line - rowBytes + x] : 0;
      const c = x >= step && y ? out[line - rowBytes + x - step] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[line + x] = (raw[at + 1 + x] + predictor) & 255;
    }
  }
  return out;
}

/**
 * Decode a PNG of any standard kind into {width, height, pixels}, the pixels
 * 8-bit straight RGBA from the top-left: grey, colour or a palette, with an
 * alpha channel or a transparent colour, 1 to 16 bits a sample, interlaced or
 * not. Gamma and colour profiles are not applied. A picture wider or taller
 * than `maxEdge` is refused before its pixels are inflated.
 */
export function readPng(bytes, {maxEdge = 16384} = {}) {
  bytes = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(SIGNATURE)) throw Error('Not a PNG file');
  let header = null, palette = null, transparency = null;
  const data = [];
  for (let at = 8; ;) {
    if (at + 12 > bytes.length) throw Error('The PNG file ends before its end chunk');
    const length = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8);
    if (at + 12 + length > bytes.length) throw Error(`The PNG file ends inside its ${type} chunk`);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (!header && type !== 'IHDR') throw Error('The PNG file does not begin with its header');
    if (type === 'IHDR') {
      if (length !== 13) throw Error('The PNG header is malformed');
      header = {width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], kind: body[9],
        interlace: body[12]};
      const kind = KINDS.get(header.kind);
      if (!kind || !kind[1].includes(header.depth) || body[10] || body[11] || header.interlace > 1)
        throw Error('The PNG file is of a kind no standard reader takes');
      if (!header.width || !header.height || header.width > maxEdge || header.height > maxEdge)
        throw Error(`The PNG picture is ${header.width} × ${header.height} pixels; each side may be 1 to ${maxEdge}`);
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  const {width, height, depth, kind, interlace} = header;
  if (kind === 3 && (!palette || palette.length % 3)) throw Error('The PNG file has a palette picture without a palette');
  const samples = KINDS.get(kind)[0], bits = samples * depth, step = Math.max(1, bits >> 3);
  const raw = inflateSync(Buffer.concat(data));
  const pixels = Buffer.alloc(width * height * 4);
  const top = (1 << depth) - 1;
  // A sample at its full depth, and as eight bits.
  const sampleAt = (row, x, index) => {
    if (depth === 16) return row.readUInt16BE((x * samples + index) * 2);
    if (depth === 8) return row[x * samples + index];
    const bit = x * depth;
    return (row[bit >> 3] >> (8 - depth - (bit & 7))) & top;
  };
  const eight = value => (depth === 16 ? value >> 8 : depth === 8 ? value : Math.round((value * 255) / top));
  const clear = kind === 0 && transparency?.length >= 2 ? transparency.readUInt16BE(0)
    : kind === 2 && transparency?.length >= 6 ? [0, 2, 4].map(at => transparency.readUInt16BE(at)) : null;
  const place = (row, x, out) => {
    if (kind === 3) {
      const index = sampleAt(row, x, 0);
      if (index * 3 + 3 > palette.length) throw Error('The PNG file names a colour beyond its palette');
      palette.copy(pixels, out, index * 3, index * 3 + 3);
      pixels[out + 3] = transparency && index < transparency.length ? transparency[index] : 255;
      return;
    }
    const values = Array.from({length: samples}, (_, index) => sampleAt(row, x, index));
    const grey = kind === 0 || kind === 4;
    const colour = grey ? [values[0], values[0], values[0]] : values.slice(0, 3);
    for (let c = 0; c < 3; c++) pixels[out + c] = eight(colour[c]);
    if (kind === 4 || kind === 6) pixels[out + 3] = eight(values[samples - 1]);
    else if (kind === 0) pixels[out + 3] = clear === values[0] ? 0 : 255;
    else pixels[out + 3] = clear && clear.every((value, c) => value === values[c]) ? 0 : 255;
  };
  let at = 0;
  for (const [x0, y0, dx, dy] of interlace ? ADAM7 : [[0, 0, 1, 1]]) {
    const columns = Math.ceil((width - x0) / dx), rows = Math.ceil((height - y0) / dy);
    if (columns <= 0 || rows <= 0) continue;
    const rowBytes = Math.ceil((columns * bits) / 8);
    const lines = unfilter(raw, at, rows, rowBytes, step);
    at += rows * (rowBytes + 1);
    for (let y = 0; y < rows; y++) {
      const row = lines.subarray(y * rowBytes, (y + 1) * rowBytes);
      for (let x = 0; x < columns; x++) place(row, x, ((y0 + y * dy) * width + x0 + x * dx) * 4);
    }
  }
  return {width, height, pixels};
}

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
  return Buffer.concat([head, body, tail]);
}

/** Width x height RGBA pixels as the bytes of an 8-bit RGBA PNG file. */
export function pngBytes(width, height, pixels) {
  if (pixels.length !== width * height * 4) throw new RangeError('Expected width * height RGBA pixels');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  const stride = width * 4, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Write width x height RGBA pixels as an 8-bit RGBA PNG file. */
export function encodePng(file, width, height, pixels) {
  writeFileSync(file, pngBytes(width, height, pixels));
}
