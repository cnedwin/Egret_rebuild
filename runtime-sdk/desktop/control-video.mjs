// SPDX-License-Identifier: Apache-2.0
// A bounded, portable AVI writer for diagnostic recordings. The player never
// invokes an encoder from PATH. The original PNGs are the pixel reference.
import fs from 'node:fs';
import path from 'node:path';
import {decodePng} from './png.mjs';

const LIMIT = 512 * 1024 * 1024;
const tag = s => Buffer.from(s, 'ascii');
const word = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const chunk = (name, body) => Buffer.concat([tag(name), word(body.length), body]);
const list = (name, data) => chunk('LIST', Buffer.concat([tag(name), ...data]));
function write(fd, data) {
  let at = 0;
  while (at < data.length) {
    const size = fs.writeSync(fd, data, at, data.length - at);
    if (!size) throw Error('Video output stopped');
    at += size;
  }
}

// AVI 1.0, one uncompressed BGR24 stream. Positive height stores bottom rows
// first. Rows are DWORD aligned. Each frame can be sought independently.
function header(width, height, size, count, fps) {
  const main = Buffer.alloc(56), stream = Buffer.alloc(56), format = Buffer.alloc(40);
  main.writeUInt32LE(Math.round(1e6 / fps));
  main.writeUInt32LE(Math.min(0xffffffff, size * fps), 4);
  main.writeUInt32LE(0x10, 12);
  main.writeUInt32LE(count, 16);
  main.writeUInt32LE(1, 24);
  main.writeUInt32LE(size, 28);
  main.writeUInt32LE(width, 32);
  main.writeUInt32LE(height, 36);
  stream.write('vidsDIB ', 0, 'ascii');
  stream.writeUInt32LE(1, 20);
  stream.writeUInt32LE(fps, 24);
  stream.writeUInt32LE(count, 32);
  stream.writeUInt32LE(size, 36);
  stream.writeUInt32LE(0xffffffff, 40);
  stream.writeUInt16LE(width, 52);
  stream.writeUInt16LE(height, 54);
  format.writeUInt32LE(40);
  format.writeInt32LE(width, 4);
  format.writeInt32LE(height, 8);
  format.writeUInt16LE(1, 12);
  format.writeUInt16LE(24, 14);
  format.writeUInt32LE(size, 20);
  const description = list('hdrl', [chunk('avih', main), list('strl', [chunk('strh', stream), chunk('strf', format)])]);
  const body = (8 + size) * count;
  return Buffer.concat([tag('RIFF'), word(4 + description.length + 12 + body + 8 + 16 * count),
    tag('AVI '), description, tag('LIST'), word(4 + body), tag('movi')]);
}

function dimensions(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(24);
    if (fs.readSync(fd, b, 0, b.length, 0) !== b.length || b.toString('ascii', 1, 4) !== 'PNG')
      throw Error('Expected a captured PNG');
    const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
    if (!width || !height || width > 16384 || height > 16384 || width * height > 16777216)
      throw Error('Recording exceeds the 16 megapixel frame limit');
    return {width, height};
  } finally { fs.closeSync(fd); }
}

export function encodeRecording(dir, id, count, fps) {
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isInteger(count) || count < 1 || count > 600 ||
      !Number.isInteger(fps) || fps < 1 || fps > 240) throw Error('Invalid recording bounds');
  const frame = i => path.join(dir, 'record-' + id + '-' + i + '.png');
  const {width, height} = dimensions(frame(0));
  const stride = (width * 3 + 3) & ~3, size = height * stride;
  let frames = 0, reason = null;
  for (; frames < count; frames++) {
    if ((frames + 1) * (size + 24) + 232 > LIMIT) { reason = 'videoByteLimit'; break; }
    const next = dimensions(frame(frames));
    if (next.width !== width || next.height !== height) { reason = 'sizeChanged'; break; }
  }
  const file = 'video-' + id + '.avi';
  const fd = fs.openSync(path.join(dir, file), 'wx', 0o600);
  try {
    write(fd, header(width, height, size, frames, fps));
    const index = Buffer.alloc(frames * 16), pixels = Buffer.alloc(size);
    for (let i = 0; i < frames; i++) {
      const source = decodePng(frame(i));
      if (source.width !== width || source.height !== height) throw Error('A recorded frame changed');
      for (let y = 0; y < height; y++) {
        let to = (height - y - 1) * stride;
        for (let from = y * width * 4, end = from + width * 4; from < end; from += 4) {
          pixels[to++] = source.pixels[from + 2];
          pixels[to++] = source.pixels[from + 1];
          pixels[to++] = source.pixels[from];
        }
      }
      write(fd, tag('00db'));
      write(fd, word(size));
      write(fd, pixels);
      index.write('00db', 16 * i, 'ascii');
      index.writeUInt32LE(0x10, 16 * i + 4);
      index.writeUInt32LE(4 + (size + 8) * i, 16 * i + 8);
      index.writeUInt32LE(size, 16 * i + 12);
    }
    write(fd, chunk('idx1', index));
  } finally { fs.closeSync(fd); }
  return {file, width, height, count: frames, fps, reason, captured: count};
}
