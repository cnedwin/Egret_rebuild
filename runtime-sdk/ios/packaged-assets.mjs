// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {copyFile, readFile, writeFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {inputFile, relativeName} from '../project/input-files.mjs';
import {readNativeCapabilityRequirements,readNativeFrameRate,readNativeSenses} from '../project/game-capabilities.mjs';

export async function readProject(project, ios = false) {
  const desc=JSON.parse(await readFile(await inputFile(project,'project.json'),'utf8'));
  const entryName=relativeName(desc.portableEntry??desc.script??'main.mjs');
  const entry=await inputFile(project,entryName);
  if (!Array.isArray(desc.assets??[])) throw Error('Expected a project assets array');
  const names=new Set(['project.json',entryName.toLowerCase()]);
  const models=ios && desc.nativeModels!==undefined ? desc.nativeModels : [];
  if (!Array.isArray(models) || models.length>(desc.assets?.length ?? 0) ||
      models.some(name=>typeof name!=='string' || !/\.glb$/i.test(name))) throw Error('Invalid nativeModels list');
  const selected=new Set(models);
  if (selected.size!==models.length) throw Error('Duplicate native model');
  const assets=[];
  for (const name of desc.assets??[]) {
    relativeName(name);
    if (name.length>1024 || names.has(name.toLowerCase())) throw Error('Conflicting or oversized project asset name: '+name);
    names.add(name.toLowerCase());
    assets.push({name,source:await inputFile(project,name),...(selected.delete(name)&&{model:true})});
  }
  if (selected.size) throw Error('Unlisted native model');
  const orientation=desc.orientation;
  if (orientation !== undefined && orientation !== 'landscape' && orientation !== 'portrait') {
    throw Error('Project orientation must be landscape or portrait');
  }
  const {dynamicViewport}=desc;
  if (dynamicViewport !== undefined && typeof dynamicViewport !== 'boolean') throw Error('Expected dynamicViewport boolean');
  const {shadersTranslated}=desc;
  if (shadersTranslated !== undefined && typeof shadersTranslated !== 'boolean') throw Error('Expected shadersTranslated boolean');
  const capabilities = readNativeCapabilityRequirements(desc.nativeCapabilities);
  const nativeFrameRate=readNativeFrameRate(desc.nativeFrameRate);
  return {entry,assets,orientation,
    ...(dynamicViewport!==undefined && {dynamicViewport}),
    ...(shadersTranslated!==undefined && {shadersTranslated}),
    ...(ios && desc.nativeModels!==undefined && {nativeModels:models}),
    ...(desc.nativeMetal!==undefined && {nativeMetal:desc.nativeMetal}),
    ...(nativeFrameRate!==undefined && {nativeFrameRate}),
    ...readNativeSenses(desc),
    ...(capabilities!==undefined && {capabilities})};
}

const fileName=name=>'asset-'+createHash('sha256').update(name,'utf8').digest('hex')+'.data';

async function commitManifest(target,entries) {
  await writeFile(path.join(target,'assets.json'),JSON.stringify(Object.fromEntries(entries),null,2)+'\n');
}

export async function stageAssets(target,assets=[]) {
  const entries=[];
  for (const {name,source} of assets) {
    const resource=fileName(name), output=path.join(target,resource);
    await copyFile(source,output);
    // Hash the exact bundled file, not an independently reread customer input.
    const hash=createHash('sha256');
    for await (const data of createReadStream(output)) hash.update(data);
    const {size:bytes}=await stat(output);
    entries.push([name,{resource,bytes,sha256:hash.digest('hex')}]);
  }
  await commitManifest(target,entries);
}

export function referenceFiles() {
  const bytes=new Uint8Array(262147);
  for (let index=0;index<bytes.length;index++) bytes[index]=index*17%251;
  return [['level.json',Buffer.from(JSON.stringify({label:'白鹭😀',color:0x31ac92,x:24}))],
    ['map.bin',bytes]];
}

export async function writeReferenceAssets(target) {
  const entries=[];
  for(const [name,value] of referenceFiles()){
    const resource=fileName(name);
    await writeFile(path.join(target,resource),value);
    entries.push([name,{resource,bytes:value.length,sha256:createHash('sha256').update(value).digest('hex')}]);
  }
  await commitManifest(target,entries);
}
