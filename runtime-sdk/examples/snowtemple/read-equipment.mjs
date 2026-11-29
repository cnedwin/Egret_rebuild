// SPDX-License-Identifier: Apache-2.0
import equipmentSizes from './equipment-sizes.mjs';

export async function readEquipment({ assets, signal }, file) {
  const size = equipmentSizes[file];
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Unknown equipment: ' + file);
  if (size <= 256 * 1024) return assets.readBytes(file, signal);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for await (const chunk of assets.readChunks(file, signal)) {
    if (chunk.length > size - offset) throw new Error('Oversized equipment: ' + file);
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== size) throw new Error('Incomplete equipment: ' + file);
  return bytes;
}
