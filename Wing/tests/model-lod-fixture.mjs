// SPDX-License-Identifier: Apache-2.0
// A two-pixel PNG and GLB generated from the caller's public World3D entry.
import { crc32, deflateSync } from 'node:zlib';

export function sphere({ createSphereGeometry3D, exportGlb3D }, width = 80) {
  const geometry = createSphereGeometry3D({ widthSegments: width, heightSegments: Math.floor(width * 0.75) });
  try {
    return Buffer.from(exportGlb3D(geometry));
  } finally {
    geometry.dispose();
  }
}

export function changeDocument(bytes, edit) {
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, end));
  edit(doc);
  const text = Buffer.from(JSON.stringify(doc)),
    n = Math.ceil(text.length / 4) * 4;
  const result = Buffer.concat([bytes.subarray(0, 20), text, Buffer.alloc(n - text.length, 32), bytes.subarray(end)]);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(n, 12);
  return result;
}

export function texture(bytes) {
  const source = Buffer.from(bytes),
    end = 20 + source.readUInt32LE(12);
  const doc = JSON.parse(source.subarray(20, end));
  const chunk = (type, bytes) => {
    const data = Buffer.alloc(bytes.length + 12);
    data.writeUInt32BE(bytes.length);
    data.write(type, 4);
    data.set(bytes, 8);
    data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4);
    return data;
  };
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.from([0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
    chunk('IDAT', deflateSync(Buffer.from([0, 45, 89, 126, 255, 100, 194, 42, 255]))),
    chunk('IEND', Buffer.alloc(0))
  ]);
  const binary = Buffer.concat([source.subarray(end + 8), png]);
  doc.textures = [{ source: 0 }];
  doc.images = [{ bufferView: doc.bufferViews.length, mimeType: 'image/png' }];
  doc.bufferViews.push({ buffer: 0, byteOffset: doc.buffers[0].byteLength, byteLength: png.length });
  doc.buffers[0].byteLength = binary.length;
  doc.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  const text = Buffer.from(JSON.stringify(doc)),
    n = (text.length + 3) & ~3;
  const out = Buffer.alloc(28 + n + ((binary.length + 3) & ~3));
  source.copy(out, 0, 0, 20);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(n, 12);
  out.fill(32, 20, 20 + n);
  out.set(text, 20);
  out.writeUInt32LE(out.length - 28 - n, 20 + n);
  out.writeUInt32LE(0x004e4942, 24 + n);
  out.set(binary, n + 28);
  return out;
}
