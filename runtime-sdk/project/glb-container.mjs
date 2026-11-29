// SPDX-License-Identifier: Apache-2.0
export const MAX_GLB_BYTES = 8 * 1024 * 1024;

// Accumulate directly into the size declared by the GLB header. The host backs
// this iterator with one bounded read at a time, and return() releases it early.
export async function readGlbContainer(assets, path, signal, onProgress) {
  const header = new Uint8Array(12);
  let total = 0,
    bytes;
  for await (const chunk of assets.readChunks(path, signal)) {
    if (!bytes) {
      const take = Math.min(chunk.length, header.length - total);
      header.set(chunk.subarray(0, take), total);
      if (total + take < header.length) {
        total += take;
        continue;
      }
      const view = new DataView(header.buffer);
      const size = view.getUint32(8, true);
      if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || size < 20 || size > MAX_GLB_BYTES)
        throw new RangeError('Invalid packaged GLB header or size');
      bytes = new Uint8Array(size);
      bytes.set(header);
    }
    if (chunk.length > bytes.length - total) throw new RangeError('GLB exceeds its declared size');
    bytes.set(chunk, total);
    total += chunk.length;
    if (onProgress) {
      // Exiting the loop closes the current reader before another chunk is requested.
      onProgress(total, bytes.byteLength);
      if (signal?.aborted) throw signal.reason;
    }
  }
  if (!bytes || total !== bytes.length) throw new RangeError('Incomplete packaged GLB');
  return bytes;
}
