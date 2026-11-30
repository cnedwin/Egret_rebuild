// SPDX-License-Identifier: Apache-2.0
// Build-only tooling packages contain dynamic CommonJS/data imports. Copy the
// actual installed dependency closure, not esbuild guesses or npm caches.
import {lstat,readFile,readdir,realpath} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {logicalPath,ownerRelativePath,samePhysicalPath} from '../../../tools/lib/file-identity.mjs';

const packageName=/^(?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*$/;
const exactVersion=/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/;
const excluded=new Set(['node_modules','.git','.cache','.npm','.pnpm','coverage']);
const maxPackages=64,maxEntries=16384,maxFiles=8192,maxBytes=32*1024*1024,maxFileBytes=16*1024*1024;
const sort=(a,b)=>a<b?-1:a>b?1:0;
function contains(root,file){
  try{ownerRelativePath(root,file);return true;}catch{return false;}
}
function validName(name){return typeof name==='string'&&packageName.test(name);}
async function packageRoot(owner,name,installed){
  const require=createRequire(owner);
  let directory;
  try{directory=path.dirname(require.resolve(name+'/package.json'));}
  catch(error){
    if(!['MODULE_NOT_FOUND','ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code))throw error;
    directory=path.dirname(require.resolve(name));
  }
  directory=await realpath(directory);
  for(;;){
    if(!contains(installed,directory))throw new Error('Installed package resolved outside the workspace dependency root: '+name);
    try{
      const file=path.join(directory,'package.json');
      if(!(await lstat(file)).isFile())throw new Error('Non-regular package manifest: '+name);
      const manifest=JSON.parse(await readFile(file,'utf8'));
      if(manifest.name===name)return {directory,manifest};
    }catch(error){if(error.code!=='ENOENT')throw error;}
    const parent=path.dirname(directory);
    if(parent===directory)throw new Error('Cannot find installed package manifest: '+name);
    directory=parent;
  }
}
function dependencies(manifest){
  // These build-only tools require only ordinary production dependencies.
  // Refuse unreviewed optional/peer installation semantics rather than making
  // a flat detached bundle that might resolve a different version.
  if(Object.keys(manifest.optionalDependencies??{}).length||Object.keys(manifest.peerDependencies??{}).length)
    throw new Error('Unsupported optional/peer dependency in build kit: '+manifest.name);
  const entries=Object.keys(manifest.dependencies??{}).sort(sort);
  if(entries.some(name=>!validName(name)))throw new Error('Unexpected dependency name: '+manifest.name);
  return entries;
}

/** Plan a bounded flat node_modules closure of regular installed inputs. */
export async function collectBuildKitDependencies({owner,installRoot,roots}){
  const installed=await realpath(installRoot);
  if(!(await lstat(installed)).isDirectory()||!Array.isArray(roots)||!roots.length)
    throw new Error('Invalid build kit dependency input');
  const known=new Map();
  let entries=0,files=0,bytes=0;
  async function list(directory,relative='',depth=0){
    if(depth>64)throw new Error('Build kit dependency depth budget exceeded');
    const result=[];
    for(const name of (await readdir(directory)).sort(sort)){
      if(excluded.has(name))continue;
      if(++entries>maxEntries)throw new Error('Build kit dependency entry budget exceeded');
      const source=path.join(directory,name),logical=logicalPath(relative?relative+'/'+name:name);
      const stat=await lstat(source);
      if(stat.isDirectory())result.push(...await list(source,logical,depth+1));
      else if(stat.isFile()){
        files++;bytes+=stat.size;
        if(files>maxFiles||bytes>maxBytes||stat.size>maxFileBytes)
          throw new Error('Build kit dependency file/byte budget exceeded');
        result.push({source,path:logical});
      }else throw new Error('Non-regular package input: '+logical);
    }
    return result;
  }
  async function visit(declaring,name,expected){
    if(!validName(name)||(expected!==undefined&&!exactVersion.test(expected)))
      throw new Error('Invalid build kit package identity');
    const {directory,manifest}=await packageRoot(declaring,name,installed);
    if(!contains(installed,directory)||!(await lstat(directory)).isDirectory())
      throw new Error('Installed package resolved outside the workspace dependency root: '+name);
    if(!exactVersion.test(manifest.version)||(expected!==undefined&&manifest.version!==expected))
      throw new Error('Unexpected package version: '+name);
    const prior=known.get(name);
    if(prior){
      // A detached kit installs one on-disk location per package name.
      if(prior.version!==manifest.version||!samePhysicalPath(prior.directory,directory))
        throw new Error('Incompatible or ambiguous duplicate flat package: '+name);
      return;
    }
    if(known.size>=maxPackages)throw new Error('Build kit dependency count budget exceeded');
    const row={name,version:manifest.version,directory,files:[]};
    known.set(name,row);
    row.files=await list(directory);
    if(!row.files.some(file=>/^(?:LICENSE|LICENCE|COPYING)(?:[._-]|$)/i.test(file.path)))
      throw new Error('Missing installed package license: '+name);
    for(const child of dependencies(manifest))await visit(path.join(directory,'package.json'),child);
  }
  for(const entry of roots){
    if(!Array.isArray(entry)||entry.length!==2)throw new Error('Exact root package/version required');
    await visit(owner,entry[0],entry[1]);
  }
  return [...known.values()].sort((a,b)=>sort(a.name,b.name));
}
