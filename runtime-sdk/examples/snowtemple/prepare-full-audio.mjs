// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {logicalPath} from '../../../tools/lib/file-identity.mjs';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {inputFile} from '../../project/input-files.mjs';

export async function prepareFullAudio(source,project) {
  const record=JSON.parse(await readFile(new URL('./full-audio-source.json',import.meta.url),'utf8'));
  const data=new Map();
  // Verify every original before deriving the native event palette or copying playable media.
  for (const [name,expected] of Object.entries(record.files)) {
    const bytes=await readFile(await inputFile(source,logicalPath(name)));
    if (createHash('sha256').update(bytes).digest('hex')!==expected) throw Error('SnowTemple audio source differs: '+name);
    data.set(name,bytes);
  }
  const sourceText=data.get('src/audio.mjs').toString('utf8');
  const begin=sourceText.indexOf('const SCENES = '),end=sourceText.indexOf('export function createAudio()');
  if (begin<0 || end<=begin) throw Error('SnowTemple audio palette boundary differs');
  const facade="import {createFullAudio as open} from './full-audio-driver.mjs';\n"+
    sourceText.slice(begin,end)+"export const createFullAudio = host => open(host,{SCENES,UI,MIN_GAP,forEvent});\n";
  await writeFile(path.join(project,'full-audio.mjs'),facade,{flag:'wx'});
  await copyFile(new URL('./full-audio.mjs',import.meta.url),path.join(project,'full-audio-driver.mjs'));
  const assets=[];
  for (const [name,bytes] of data) {
    if (name==='src/audio.mjs') continue;
    const dest=name.startsWith('assets/')?name.slice('assets/'.length):name;
    await mkdir(path.dirname(path.join(project,dest)),{recursive:true});
    await writeFile(path.join(project,dest),bytes,{flag:'wx'});
    assets.push(dest);
  }
  return assets;
}
