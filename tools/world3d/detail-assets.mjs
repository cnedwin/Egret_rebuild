// SPDX-License-Identifier: Apache-2.0
// Produce our own field, cutouts and static levels. No game files, network access or renderer.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createSphereGeometry3D, simplifyGeometry3D } from '@egret/engine/world3d';
import { simplifyStaticLod } from '../adaptive-lod.mjs';
import { encodeColorMap, maskCoverage, colorChain, writeKtx2 } from '../lib/textures3d.mjs';

export function detailModels() {
  const sphere = createSphereGeometry3D({ radius: 1 });
  const simple = simplifyGeometry3D(sphere, { triangles: 12 }).geometry;
  const quality = simplifyStaticLod(sphere, { triangles: 12, minIou: 0.975 });
  function model(g) {
    return {
      position: [...g.getAttribute('position').data],
      normal: [...g.getAttribute('normal').data],
      index: [...g.index.data]
    };
  }
  return { simple: model(simple), quality: model(quality.geometry), attempts: quality.attempts };
}

// End points of two independent BC4 blocks. Each little tile has a constant normal.
export function normalTiles(edge) {
  const levels = [];
  for (let size = edge; size; size >>= 1) {
    const n = Math.ceil(size / 4);
    const bytes = new Uint8Array(n * n * 16);
    const slopes = Uint8Array.from({ length: n }, (_, i) => 128 + 57 * Math.sin(((i + 0.5) * 8 * Math.PI) / n));
    for (let i = 0; i < n * n; i++) {
      bytes[i * 16] = slopes[i % n];
      bytes[i * 16 + 8] = slopes[Math.floor(i / n)];
    }
    levels.push(bytes);
  }
  return writeKtx2('bc5', edge, edge, levels);
}

export function leaves(side) {
  const pixels = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const x = (i % side) / side - 0.5,
      y = Math.floor(i / side) / side;
    const branch = Math.pow(1 - y, 0.65) * 0.48;
    const blade = Math.sin(130 * (y - 0.46 * Math.abs(x)) + 0.5 * Math.sin(44 * x));
    const filled = Math.abs(x) < 0.012 || (Math.abs(x) < branch && blade > 0.38);
    pixels.set([70 + 80 * y, 120 + 90 * y, 47, filled ? 255 : 0], i * 4);
  }
  return pixels;
}

export async function assets(folder) {
  fs.mkdirSync(folder);
  const put = (name, data) => fs.writeFileSync(path.join(folder, name), data, { flag: 'wx' });
  put('relief.ktx2', normalTiles(4096));
  put('stone.json', JSON.stringify(detailModels()));
  const side = 256,
    pixels = leaves(side);
  const data = Uint8Array.from(pixels, (_, i) => [210, i % 8 ? 180 : 25, 180, 255][i % 4]);
  for (const mode of ['base', 'new']) {
    const mask = mode === 'new' ? { alphaCutoff: 0.5 } : {};
    put('leaves-' + mode + '.ktx2', await encodeColorMap(pixels, side, side, mask));
    put('orm-' + mode + '.ktx2', await encodeColorMap(data, side, side, { srgb: false, orm: mode === 'new' }));
    const levels = colorChain(pixels, side, side, true, mask);
    console.log(
      mode,
      'mask before compression',
      levels.map(l => maskCoverage(l.data, 0.5))
    );
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await assets(process.argv[2]);
