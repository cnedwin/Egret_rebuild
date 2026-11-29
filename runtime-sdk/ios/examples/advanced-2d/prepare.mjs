// SPDX-License-Identifier: Apache-2.0
// Generate the three original, lossless/lossy images used by the portable project.
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PNG} from 'pngjs';

function png(width, height, color) {
  const result = new PNG({width, height});
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) result.data.set([...color(x, y), 255], 4 * (y * width + x));
  }
  return PNG.sync.write(result);
}

export async function prepare(out) {
  await mkdir(out);
  const temp = await mkdtemp(join(tmpdir(), 'egret-advanced-image-'));
  try {
    const colors = [[255,0,0], [0,255,0], [0,0,255], [255,255,0]];
    await writeFile(join(out, 'tiles.png'), png(4, 4, (x, y) => colors[(y >> 1) * 2 + (x >> 1)]));
    await writeFile(join(out, 'patch.png'), png(2, 2, () => [210,48,179]));
    const solid = join(temp, 'replacement.png');
    await writeFile(solid, png(6, 2, () => [36,145,208]));
    execFileSync('/usr/bin/sips', ['-s','format','jpeg','-s','formatOptions','100',solid,'--out',join(out,'wide.jpg')]);
    await copyFile(new URL('./board.mjs', import.meta.url), join(out,'board.mjs'));
    await writeFile(join(out, 'project.json'), JSON.stringify({
      portableEntry:'board.mjs', orientation:'landscape', assets:['tiles.png','patch.png','wide.jpg']
    }, null, 2) + '\n');
  } catch (error) {
    await rm(out, {recursive:true, force:true});
    throw error;
  } finally { await rm(temp, {recursive:true, force:true}); }
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw Error('Usage: prepare.mjs <new project directory>');
  await prepare(process.argv[2]);
}
