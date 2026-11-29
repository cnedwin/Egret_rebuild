// SPDX-License-Identifier: Apache-2.0
import { open, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stageAssets } from '../ios/packaged-assets.mjs';
import { PART_BYTES, rawPart } from './asset-layout.mjs';

export async function stageRawAssets(directory, assets) {
  await stageAssets(directory, assets);
  const manifest = JSON.parse(await readFile(path.join(directory, 'assets.json'), 'utf8'));
  for (const meta of Object.values(manifest)) {
    if (meta.bytes <= PART_BYTES) continue;
    const filename = path.join(directory, meta.resource);
    const source = await open(filename, 'r');
    const buffer = Buffer.allocUnsafe(PART_BYTES);
    try {
      for (let offset = 0; offset < meta.bytes; offset += PART_BYTES) {
        const length = Math.min(buffer.length, meta.bytes - offset);
        let filled = 0;
        while (filled < length) {
          const { bytesRead } = await source.read(buffer, filled, length - filled, offset + filled);
          if (!bytesRead) throw Error('Staged Harmony asset truncated');
          filled += bytesRead;
        }
        await writeFile(path.join(directory, rawPart(meta, offset)), buffer.subarray(0, length), { flag: 'wx' });
      }
    } finally { await source.close(); }
    await unlink(filename);
  }
}
