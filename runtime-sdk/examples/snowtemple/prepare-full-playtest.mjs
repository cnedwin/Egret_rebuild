// SPDX-License-Identifier: Apache-2.0
import {cp,lstat,mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fingerprintFile,ownerRelativePath,samePhysicalPath} from '../../../tools/lib/file-identity.mjs';
import {existsSync} from 'node:fs';
import {readFullSourceLock} from './full-source-lock.mjs';

const [input,source,output]=process.argv.slice(2);
if (!output || process.argv.length!==5) throw Error('Usage: node prepare-full-playtest.mjs <prepared-full-project> <pinned-SnowTemple> <new-QA-project>');
async function directoryOwner(name) {
  const spelling=path.resolve(name),state=await lstat(spelling);
  if (state.isSymbolicLink() || !state.isDirectory()) throw Error('Expected a directory owner, not a symbolic link');
  return realpath(spelling);
}
const project=await directoryOwner(input), upstream=await directoryOwner(source), target=path.resolve(output);
const directory=path.dirname(fileURLToPath(import.meta.url));
fingerprintFile(project,'project.json');
fingerprintFile(project,'full-scene.mjs');
const manifest=JSON.parse(await readFile(path.join(project,'project.json'),'utf8'));
if (manifest.portableEntry!=='full-scene.mjs' || manifest.orientation!=='landscape') throw Error('Prepare the full production game first');
const bot=fingerprintFile(upstream,'test/bot.mjs');
const sourceLock=path.join(project,'source-lock.json');
if (existsSync(sourceLock)) fingerprintFile(project,'source-lock.json');
const {pins}=await readFullSourceLock(existsSync(sourceLock)?sourceLock:undefined);
if(bot.sha256!==pins.playtest['test/bot.mjs']) throw Error('The original SnowTemple test player differs from the pinned input');
for (const [name,hash] of Object.entries(pins.files).filter(([name])=>name.startsWith('src/rules/'))) {
  const rule=name.slice('src/'.length);
  if(fingerprintFile(upstream,name).sha256!==hash || fingerprintFile(project,'original/'+rule).sha256!==hash)
    throw Error('The '+rule+' rules differ from the original pinned game');
}
const body=await readFile(path.join(upstream,'test/bot.mjs'),'utf8');
const imports=body.match(/from '\.\.\/src\/rules\/(?:arena|game|tune)\.mjs'/g);
if(imports?.length!==3) throw Error('Unexpected pinned test player imports');
try{await lstat(target);throw Error('Choose a new output directory');}catch(e){if(e.code!=='ENOENT')throw e;}
await mkdir(path.dirname(target),{recursive:true});
const parent=await realpath(path.dirname(target));
function contained(owner,folder) {
  if (samePhysicalPath(owner,folder)) return true;
  try {ownerRelativePath(owner,folder);return true;} catch (error) {if(error instanceof RangeError)return false;throw error;}
}
if (contained(project,parent) || contained(upstream,parent)) throw Error('Keep the QA output outside its two input owners');
const stage=await mkdtemp(path.join(parent,'.egret-diagnostic-'));
try {
  await cp(project,stage,{recursive:true,filter:async file=>{
    if ((await lstat(file)).isSymbolicLink()) throw Error('Prepared projects must contain regular files and directories');
    return true;
  }});
  for(const name of ['full-playtest.mjs','full-playtest-route.mjs','full-test-driver.mjs'])
    await cp(path.join(directory,name),path.join(stage,name),{errorOnExist:true,force:false});
  await writeFile(path.join(stage,'full-test-bot.mjs'),body.replaceAll("from '../src/rules/","from './original/rules/"),{flag:'wx'});
  if (manifest.script) {
    const launcher=path.join(stage,manifest.script);
    const script=await readFile(launcher,'utf8');
    if (!script.includes("'./full-scene.mjs'")) throw Error('Unexpected full game Android launcher');
    await writeFile(launcher,script.replace("'./full-scene.mjs'","'./full-playtest.mjs'"));
  }
  await writeFile(path.join(stage,'project.json'),JSON.stringify({...manifest,name:'风雪山神庙 玩法验收',portableEntry:'full-playtest.mjs'},null,2)+'\n');
  await rename(stage,target);
} finally {await rm(stage,{recursive:true,force:true});}
console.log('Prepared the separate native gameplay diagnostic project.');
