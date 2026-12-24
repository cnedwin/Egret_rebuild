// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {copyFile, mkdtemp, readFile, rename, rm, writeFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {deflateRawSync} from 'node:zlib';
import {MAX_GLB_BYTES} from '../project/glb-container.mjs';
import {packAudio,packOgg} from './packed-audio.mjs';
import {optimizeModel} from './prepare-model.mjs';
async function commitManifest(target,entries) {
  await writeFile(path.join(target,'assets.json'),JSON.stringify(Object.fromEntries(entries),null,2)+'\n');
}

export async function stageIosAssets(target,assets=[],estimateArchive=false,remoteAssets) {
  // Estimate the ZIP credit only once per physical replacement. Bound the
  // additional build work even for games with a very large audio library.
  let remaining=estimateArchive ? 256*1024*1024 : 0, savings=0;
  const entries=[], stored=new Set(), audio=new Map();
  const scratch=await mkdtemp(path.join(target,'.staging-'));
  try {
    for (const {name,source,model} of assets) {
      const file=path.join(scratch,'asset.data');
      await copyFile(source,file);
      let {size:bytes}=await stat(file);
      // Only exporter-declared model inputs can change representation. Opaque
      // binary resources and models with a topology-bound LOD remain exact.
      let credit=0;
      const measure=(input,output)=>{
        // Remote media still gets the same GLB and ALAC processing, but cannot
        // pay for local ASTC pages or consume the archive measurement budget.
        if(remoteAssets?.has(name)||input.length>remaining)return;
        remaining-=input.length;
        credit=deflateRawSync(input).length-deflateRawSync(output).length;
      };
      if (model && bytes<=MAX_GLB_BYTES) {
        const input=await readFile(file);
        const result=optimizeModel(input);
        if (result.length<bytes) {
          measure(input,result);
          await writeFile(file,result);
          bytes=result.length;
        }
      }
      // The script reads what the player plays, so it finds the length in the AAC file.
      if (/\.ogg$/i.test(name) && await packOgg(file)) ({size:bytes}=await stat(file));
      const hash=createHash('sha256');
      for await (const data of createReadStream(file)) hash.update(data);
      const sha256=hash.digest('hex');
      let packed;
      if (/\.wav$/i.test(name)) {
        if (!audio.has(sha256)) audio.set(sha256,await packAudio(file,measure));
        packed=audio.get(sha256);
      }
      const resource='asset-'+(packed?.storedSha256??sha256)+'.data';
      if (!stored.has(resource)) {
        await rename(file,path.join(target,resource));
        stored.add(resource);
        savings+=credit;
      } else await rm(file);
      entries.push([name,{resource,bytes,sha256,...packed}]);
    }
    await commitManifest(target,entries);
    return savings;
  } finally {
    await rm(scratch,{recursive:true,force:true});
  }
}
