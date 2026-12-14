// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {copyFile, mkdtemp, readFile, rename, rm, writeFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {MAX_GLB_BYTES} from '../project/glb-container.mjs';
import {packAudio} from './packed-audio.mjs';
import {optimizeModel} from './prepare-model.mjs';
async function commitManifest(target,entries) {
  await writeFile(path.join(target,'assets.json'),JSON.stringify(Object.fromEntries(entries),null,2)+'\n');
}

export async function stageIosAssets(target,assets=[]) {
  const entries=[], stored=new Set(), audio=new Map();
  const scratch=await mkdtemp(path.join(target,'.staging-'));
  try {
    for (const {name,source,model} of assets) {
      const file=path.join(scratch,'asset.data');
      await copyFile(source,file);
      let {size:bytes}=await stat(file);
      // Only exporter-declared model inputs can change representation. Opaque
      // binary resources and models with a topology-bound LOD remain exact.
      if (model && bytes<=MAX_GLB_BYTES) {
        const result=optimizeModel(await readFile(file));
        if (result.length<bytes) {
          await writeFile(file,result);
          bytes=result.length;
        }
      }
      const hash=createHash('sha256');
      for await (const data of createReadStream(file)) hash.update(data);
      const sha256=hash.digest('hex');
      let packed;
      if (/\.wav$/i.test(name)) {
        if (!audio.has(sha256)) audio.set(sha256,await packAudio(file));
        packed=audio.get(sha256);
      }
      const resource='asset-'+(packed?.storedSha256??sha256)+'.data';
      if (!stored.has(resource)) {
        await rename(file,path.join(target,resource));
        stored.add(resource);
      } else await rm(file);
      entries.push([name,{resource,bytes,sha256,...packed}]);
    }
    await commitManifest(target,entries);
  } finally {
    await rm(scratch,{recursive:true,force:true});
  }
}
