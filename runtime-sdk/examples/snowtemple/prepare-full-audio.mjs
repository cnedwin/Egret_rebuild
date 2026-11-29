// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {logicalPath} from '../../../tools/lib/file-identity.mjs';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {inputFile} from '../../project/input-files.mjs';

export async function prepareFullAudio(source,project,files) {
  const data=new Map();
  // Verify every original before deriving the native event palette or copying playable media.
  for (const [name,expected] of Object.entries(files)) {
    const bytes=await readFile(await inputFile(source,logicalPath(name)));
    if (createHash('sha256').update(bytes).digest('hex')!==expected) throw Error('SnowTemple audio source differs: '+name);
    data.set(name,bytes);
  }
  const paletteSource='src/audio-palette.mjs';
  let paletteImport;
  if (data.has(paletteSource)) {
    await writeFile(path.join(project,'audio-palette.mjs'),data.get(paletteSource),{flag:'wx'});
    paletteImport="import {SCENES,UI,MIN_GAP,forEvent} from './audio-palette.mjs';\n";
  } else {
    // The immutable reference checkout predates the standalone cue module.
    const sourceText=data.get('src/audio.mjs').toString('utf8');
    const begin=sourceText.indexOf('const SCENES = '),end=sourceText.indexOf('export function createAudio()');
    if (begin<0 || end<=begin) throw Error('SnowTemple audio palette boundary differs');
    paletteImport=sourceText.slice(begin,end);
  }
  const facade="import {createFullAudio as open} from './full-audio-driver.mjs';\n"+
    paletteImport+"export const createFullAudio = host => open(host,{SCENES,UI,MIN_GAP,forEvent});\n";
  await writeFile(path.join(project,'full-audio.mjs'),facade,{flag:'wx'});
  await copyFile(new URL('./full-audio.mjs',import.meta.url),path.join(project,'full-audio-driver.mjs'));
  const assets=[];
  for (const [name,bytes] of data) {
    if (name.startsWith('src/')) continue;
    const dest=name.startsWith('assets/')?name.slice('assets/'.length):name;
    await mkdir(path.dirname(path.join(project,dest)),{recursive:true});
    await writeFile(path.join(project,dest),bytes,{flag:'wx'});
    assets.push(dest);
  }
  return assets;
}
