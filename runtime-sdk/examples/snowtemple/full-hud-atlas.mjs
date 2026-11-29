// SPDX-License-Identifier: Apache-2.0
// The preparer authenticates and stages these original modules before collecting the display
// characters. Each iPhone rasterizes the inventory using its own font.
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import {fingerprintFile} from '../../../tools/lib/file-identity.mjs';
import path from 'node:path';

const [directory] = process.argv.slice(2);
if (!directory || process.argv.length !== 3)
  throw new Error('Usage: node full-hud-atlas.mjs <prepared full game directory>');
if (!(await lstat(directory)).isDirectory()) throw Error('Expected the prepared game directory');
const project=await realpath(directory);
fingerprintFile(project,'project.json');
const manifest=JSON.parse(await readFile(path.join(project,'project.json'),'utf8'));
if (manifest.portableEntry!=='full-scene.mjs' || manifest.orientation!=='landscape')
  throw Error('Expected the prepared landscape SnowTemple game');
const inputs=['full-game.mjs','full-game-hud.mjs','full-controls.mjs','full-hud.mjs','original/dialogue.mjs','original/lessons.mjs',
  'original/rules/boons.mjs','original/rules/tiers.mjs','original/rules/yard.mjs','original/rules/tune.mjs'];
const alphabet=new Set(Array.from({length:95},(_,index)=>String.fromCodePoint(index+32)));
for(const file of inputs) {
  fingerprintFile(project,file);
  const text=await readFile(path.join(project,file),'utf8');
  for(const ch of text) if(/[^\x00-\x7f]/u.test(ch)&&!/\s/u.test(ch)) alphabet.add(ch);
}
const glyphs=[...alphabet].sort((a,b)=>a.codePointAt(0)-b.codePointAt(0)).join('');
await writeFile(path.join(project,'full-hud-metrics.mjs'),'export default '+JSON.stringify(glyphs)+';\n',{flag:'wx'});
console.log(JSON.stringify({glyphs:alphabet.size}));
