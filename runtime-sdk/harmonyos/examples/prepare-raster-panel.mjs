// SPDX-License-Identifier: Apache-2.0
import {copyFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

if(process.argv.length!==3)throw Error('Usage: prepare-raster-panel.mjs <new project directory>');
const output=process.argv[2];
await mkdir(output);
const img=new PNG({width:4,height:4});
const colors=[[255,0,0,255],[0,255,0,128],[0,0,255,255],[255,255,0,255]];
for(let y=0;y<4;y++)for(let x=0;x<4;x++)img.data.set(colors[(y>>1)*2+(x>>1)],(y*4+x)*4);
await writeFile(join(output,'tile.png'),PNG.sync.write(img));
await copyFile(new URL('./raster-panel.mjs',import.meta.url),join(output,'game.mjs'));
await writeFile(join(output,'project.json'),JSON.stringify({
  portableEntry:'game.mjs',orientation:'landscape',assets:['tile.png']
},null,2)+'\n');
