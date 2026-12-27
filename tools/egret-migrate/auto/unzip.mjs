// SPDX-License-Identifier: Apache-2.0
/** Unpacks the ZIP files that Egret Wing exports. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { refuseIn } from './say.mjs';

const END = 0x06054b50,
  ENTRY = 0x02014b50;

/** Writes everything in the ZIP `bytes` into `out`. A name that leads out of it is refused. */
export function unzipInto(bytes, out) {
  const bad = why =>
    refuseIn(
      'AUTO_EXPORT',
      `The exported game cannot be unpacked: ${why}.`,
      `导出的游戏解不开（${why}）。再运行一次试试。`
    );
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== END) end--;
  if (end < 0) bad('it is no ZIP file');
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    if (bytes.readUInt32LE(at) !== ENTRY) bad('its list is damaged');
    const [method, size, nameLength, extraLength, commentLength, local] = [
        bytes.readUInt16LE(at + 10),
        bytes.readUInt32LE(at + 20),
        ...[28, 30, 32].map(offset => bytes.readUInt16LE(at + offset)),
        bytes.readUInt32LE(at + 42)
      ],
      name = bytes.toString('utf8', at + 46, at + 46 + nameLength),
      file = path.resolve(out, name);
    at += 46 + nameLength + extraLength + commentLength;
    if (file !== path.resolve(out) && !file.startsWith(path.resolve(out) + path.sep)) bad(`it holds ${name}`);
    if (name.endsWith('/')) {
      fs.mkdirSync(file, { recursive: true });
      continue;
    }
    const begin = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28),
      packed = bytes.subarray(begin, begin + size);
    if (method !== 0 && method !== 8) bad(`${name} is packed in an unknown way`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, method ? zlib.inflateRawSync(packed) : packed);
  }
}
