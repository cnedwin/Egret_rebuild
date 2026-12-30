// SPDX-License-Identifier: Apache-2.0
// CPU-only checks for recordings made from the desktop host's RGBA frames.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {encodeRecording} from './control-video.mjs';
import {pngBytes} from './png.mjs';

function capture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-avi-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return {
    frame: i => path.join(dir, 'record-7-' + i + '.png'),
    file: path.join(dir, 'video-7.avi'),
    encode: (count, fps, id = 7) => encodeRecording(dir, id, count, fps)
  };
}

// Follow declared RIFF lengths, including alignment, without looking for tags inside pixels.
function chunks(data, tags) {
  const items = [];
  let pos = 0;
  for (const tag of tags) {
    assert.equal(data.toString('ascii', pos, pos + 4), tag);
    const size = data.readUInt32LE(pos + 4);
    pos += 8;
    items.push(data.subarray(pos, pos + size));
    pos += size + (size & 1);
  }
  assert.equal(pos, data.length);
  return items;
}
function list(data, type, tags) {
  assert.equal(data.toString('ascii', 0, 4), type);
  return chunks(data.subarray(4), tags);
}

function readVideo(file, width, height, count, fps) {
  const [riff] = chunks(fs.readFileSync(file), ['RIFF']);
  const [header, movie, index] = list(riff, 'AVI ', ['LIST', 'LIST', 'idx1']);
  const [main, streams] = list(header, 'hdrl', ['avih', 'LIST']);
  const [stream, format] = list(streams, 'strl', ['strh', 'strf']);
  assert.equal(main.readUInt32LE(0), Math.round(1e6 / fps));
  assert.ok(main.readUInt32LE(12) & 0x10); // AVIF_HASINDEX
  assert.equal(main.readUInt32LE(16), count);
  assert.equal(main.readUInt32LE(24), 1);
  assert.equal(main.readUInt32LE(32), width);
  assert.equal(main.readUInt32LE(36), height);
  assert.equal(stream.toString('ascii', 0, 8), 'vidsDIB ');
  assert.equal(stream.readUInt32LE(20), 1);
  assert.equal(stream.readUInt32LE(24), fps);
  assert.equal(stream.readUInt32LE(32), count);
  assert.equal(format.readUInt32LE(0), 40);
  assert.equal(format.readInt32LE(4), width);
  assert.equal(format.readInt32LE(8), height);
  assert.equal(format.readUInt16LE(12), 1);
  assert.equal(format.readUInt16LE(14), 24);
  assert.equal(format.readUInt32LE(16), 0); // BI_RGB
  const frames = list(movie, 'movi', Array(count).fill('00db'));
  assert.equal(index.length, 16 * count);
  for (const [i, frame] of frames.entries()) {
    const entry = index.subarray(16 * i, 16 * i + 16);
    assert.equal(entry.toString('ascii', 0, 4), '00db');
    assert.equal(entry.readUInt32LE(4), 0x10); // Independently seekable.
    assert.equal(entry.readUInt32LE(8), frame.byteOffset - 8 - movie.byteOffset);
    assert.equal(entry.readUInt32LE(12), frame.length);
    assert.equal(format.readUInt32LE(20), frame.length);
  }
  return frames;
}

test('AVI preserves RGB in bottom-up BGR24 rows and indexes each padded frame in order', t => {
  const {frame, file, encode} = capture(t);
  const first = pngBytes(2, 2, Buffer.from([1,2,3,0, 4,5,6,64, 7,8,9,128, 10,11,12,255]));
  const last = pngBytes(2, 2, Buffer.from([13,14,15,255, 16,17,18,255, 19,20,21,255, 22,23,24,255]));
  fs.writeFileSync(frame(0), first);
  fs.writeFileSync(frame(1), last);
  assert.deepEqual(encode(2, 30), {
    file: 'video-7.avi', width: 2, height: 2, count: 2, fps: 30, reason: null, captured: 2
  });
  const frames = readVideo(file, 2, 2, 2, 30);
  assert.deepEqual(frames[0], Buffer.from([9,8,7,12,11,10,0,0, 3,2,1,6,5,4,0,0]));
  assert.deepEqual(frames[1], Buffer.from([21,20,19,24,23,22,0,0, 15,14,13,18,17,16,0,0]));
  const original = fs.readFileSync(file);
  assert.throws(() => encode(2, 30), {code: 'EEXIST'});
  assert.deepEqual(fs.readFileSync(file), original);
  assert.deepEqual(fs.readFileSync(frame(0)), first);
  assert.deepEqual(fs.readFileSync(frame(1)), last);
});

for (const [width, height] of [[2, 1], [1, 2]]) {
  test('AVI ends before a resize from 1x1 to ' + width + 'x' + height + ' and keeps every PNG', t => {
    const {frame, file, encode} = capture(t);
    const pixel = pngBytes(1, 1, Buffer.from([255, 127, 15, 255]));
    const resized = pngBytes(width, height, Buffer.alloc(8));
    const inputs = [pixel, resized, pixel];
    inputs.forEach((bytes, i) => fs.writeFileSync(frame(i), bytes));
    assert.deepEqual(encode(3, 240), {
      file: 'video-7.avi', width: 1, height: 1, count: 1, fps: 240, reason: 'sizeChanged', captured: 3
    });
    assert.deepEqual(readVideo(file, 1, 1, 1, 240), [Buffer.from([15, 127, 255, 0])]);
    inputs.forEach((bytes, i) => assert.deepEqual(fs.readFileSync(frame(i)), bytes));
  });
}

test('AVI checks recording bounds before opening files and accepts the maximum edge at one frame per second', t => {
  const {frame, file, encode} = capture(t);
  for (const id of [0, 1.5, 2 ** 53]) assert.throws(() => encode(1, 1, id), /Invalid recording bounds/);
  for (const count of [0, 1.5, 601]) assert.throws(() => encode(count, 1), /Invalid recording bounds/);
  for (const fps of [0, 1.5, 241]) assert.throws(() => encode(1, fps), /Invalid recording bounds/);
  fs.writeFileSync(frame(0), pngBytes(16384, 1, Buffer.alloc(65536)));
  encode(1, 1);
  assert.equal(readVideo(file, 16384, 1, 1, 1)[0].length, 49152);
});

test('AVI rejects short, missing and oversized inputs before creating a video', t => {
  const {frame, file, encode} = capture(t);
  fs.writeFileSync(frame(0), Buffer.alloc(23));
  assert.throws(() => encode(1, 24), /Expected a captured PNG/);
  const pixel = pngBytes(1, 1, Buffer.alloc(4));
  fs.writeFileSync(frame(0), pixel);
  assert.throws(() => encode(2, 24), {code: 'ENOENT'});
  const header = pixel.subarray(0, 24);
  for (const [width, height] of [[0, 1], [1, 0], [16385, 1], [1, 16385], [4096, 4097]]) {
    header.writeUInt32BE(width, 16);
    header.writeUInt32BE(height, 20);
    fs.writeFileSync(frame(1), header);
    assert.throws(() => encode(2, 24), /frame limit/);
  }
  assert.equal(fs.existsSync(file), false);
});

test('AVI checks ten 48 MiB frames but never reads an eleventh beyond the 512 MiB budget', t => {
  const {frame, file, encode} = capture(t);
  // Header-only inputs and an existing output stop the check before any large allocation or write.
  const header = pngBytes(1, 1, Buffer.alloc(4)).subarray(0, 24);
  header.writeUInt32BE(4096, 16);
  header.writeUInt32BE(4096, 20);
  fs.writeFileSync(file, 'existing');
  for (let i = 0; i < 9; i++) fs.writeFileSync(frame(i), header);
  assert.throws(() => encode(600, 30), {code: 'ENOENT', path: frame(9)});
  fs.writeFileSync(frame(9), header);
  assert.throws(() => encode(600, 30), {code: 'EEXIST', path: file});
  assert.equal(fs.readFileSync(file, 'utf8'), 'existing');
});
