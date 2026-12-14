// SPDX-License-Identifier: Apache-2.0
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateRawSync} from 'node:zlib';
import {MAX_GLB_BYTES} from '../project/glb-container.mjs';

const MiB=1024*1024;
const digest=data=>createHash('sha256').update(data).digest('hex');
const index=(array,i)=>Array.isArray(array)&&Number.isSafeInteger(i)&&i>=0 ? array[i] : undefined;

// Inspect only the staged GLB's ordinary embedded base colors. Never resolve
// a URI or execute a loader or extension supplied by the game.
export function baseColors(input) {
  if(input.length<28||input.length>MAX_GLB_BYTES||input.readUInt32LE()!==0x46546c67||
      input.readUInt32LE(4)!==2||input.readUInt32LE(8)!==input.length||input.readUInt32LE(16)!==0x4e4f534a)return [];
  const end=20+input.readUInt32LE(12);
  if(end%4||end+8>input.length||input.readUInt32LE(end+4)!==0x004e4942||
      input.readUInt32LE(end)!==input.length-end-8)return [];
  let doc;
  try { doc=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(input.subarray(20,end))); }
  catch { return []; }
  const size=doc?.buffers?.[0]?.byteLength;
  if(doc?.asset?.version!=='2.0'||!Array.isArray(doc.buffers)||
      doc.buffers[0]?.uri!==undefined||!Number.isSafeInteger(size)||size<=0||
      Math.ceil(size/4)*4!==input.length-end-8||!Array.isArray(doc.materials)||doc.materials.length>256)return [];
  const colors=new Map();
  for(const material of doc.materials) {
    if((material?.alphaMode??'OPAQUE')!=='OPAQUE')continue;
    const texture=index(doc.textures,material?.pbrMetallicRoughness?.baseColorTexture?.index);
    const image=index(doc.images,texture?.source);
    const view=index(doc.bufferViews,image?.bufferView);
    const start=view?.byteOffset??0, length=view?.byteLength;
    if(texture?.extensions!==undefined||image?.uri!==undefined||!['image/jpeg','image/png'].includes(image?.mimeType)||
        view?.buffer!==0||view.extensions!==undefined||view.byteStride!==undefined||
        !Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(length)||length<4||length>size-start)continue;
    const offset=end+8+start;
    const data=input.subarray(offset,offset+length);
    if(image.mimeType==='image/jpeg' ? data.readUInt16BE()!==0xffd8 : data.readUInt32BE()!==0x89504e47)continue;
    colors.set(image.bufferView,{offset,length});
  }
  const ranges=[...colors.values()];
  return ranges.reduce((total,range)=>total+range.length,0)<=size ? ranges : [];
}

function compiler(dir) {
  const ios=fileURLToPath(new URL('.',import.meta.url));
  const tool=join(dir,'encode-astc');
  const result=spawnSync('/usr/bin/xcrun',['--sdk','macosx','clang','-O2','-fobjc-arc',
    join(ios,'encode-astc.m'),join(ios,'app/ImageDecoder.m'),'-late','-framework','Foundation',
    '-framework','CoreGraphics','-framework','ImageIO','-framework','Accelerate','-framework','JavaScriptCore',
    '-o',tool],{timeout:60_000});
  if(result.status===0)return tool;
  console.warn('Apple texture encoder unavailable. Using original material pages.');
}

// Originals are still required by the game's image API and recovery. Limit
// additional distribution bytes and never resample a larger requested page
// down to a cached size. Wing's distinct smaller bases have separate hashes.
export async function prepareAstc(stage,archiveSavings=0,remoteAssets) {
  if(process.platform!=='darwin')return;
  const assets=JSON.parse(await readFile(join(stage,'assets.json'),'utf8'));
  const images=new Map(),seen=new Set();
  let scanned=0;
  for(const [name,{resource,bytes,sha256}] of Object.entries(assets)) {
    // Filter before scanning or deduplicating. A local GLB still contributes
    // a shared image even if the remote model occurs first in the manifest.
    if(remoteAssets?.has(name))continue;
    if(!/\.glb$/i.test(name)||bytes>MAX_GLB_BYTES||bytes<28||scanned+bytes>256*MiB||
        !/^asset-[a-f0-9]{64}\.data$/.test(resource)||seen.has(resource))continue;
    seen.add(resource);
    const file=join(stage,resource);
    const data=await readFile(file);
    if(data.length!==bytes||digest(data)!==sha256)throw Error('Staged GLB identity changed');
    scanned+=bytes;
    const colors=baseColors(data);
    for(const {offset,length} of colors) {
      const hash=digest(data.subarray(offset,offset+length));
      if(!images.has(hash))images.set(hash,{file,offset,length,hash,shared:colors.length>1});
      if(images.size===128)break;
    }
    if(images.size===128)break;
  }
  if(!images.size)return;
  const temp=await mkdtemp(join(tmpdir(),'egret-astc-'));
  try {
    const tool=compiler(temp);
    if(!tool)return;
    // Prefer multi-material models and compact inputs when the cache cannot
    // cover the whole library. Reserve 128 KiB for the bounded index and
    // reuse only tails that passed the independent smaller-base quality check.
    const queue=[...images.values()].sort((a,b)=>Number(b.shared)-Number(a.shared)||a.length-b.length);
    const limit=Math.min(10*MiB,Math.max(MiB,Math.floor(scanned/4)))-128*1024;
    // Already-compressed blocks often survive ZIP almost intact. Reinvest
    // only part of measured media savings and retain a small model allowance.
    const archiveLimit=Math.max(MiB,Math.floor(scanned/16),Math.floor(archiveSavings*7/8));
    let archiveBytes=0;
    const pages={},files=new Map();
    let bytes=0,chains=0,peakRms=0,logicalBytes=0;
    for(const {file,offset,length,hash,shared} of queue) {
      if(limit-bytes<21872||archiveLimit-archiveBytes<21872)break;
      const input=(await readFile(file)).subarray(offset,offset+length);
      if(digest(input)!==hash)throw Error('Staged image identity changed');
      const budget=Math.min(limit-bytes,2*(archiveLimit-archiveBytes),queue.length>8&&!shared ? MiB : 8*MiB);
      const result=spawnSync(tool,[String(budget)],{input,timeout:15_000,maxBuffer:9*MiB});
      if(result.status!==0)continue;
      const data=result.stdout;
      let chain,cost;
      for(let at=0;at+52<=data.length;) {
        const w=data.readUInt32LE(at), h=data.readUInt32LE(at+4), length=data.readInt32LE(at+8);
        const rms=data.readDoubleLE(at+12), key=data.subarray(at+20,at+52).toString('hex');
        at+=52;
        if(length>0){
          if(length>data.length-at||length>limit-bytes)break;
          chain=data.subarray(at,at+length);
          cost=undefined;
          at+=length;
        }
        if(!chain||!length||-length>chain.length||!(rms>=0&&rms<=5))break;
        const size=w+'x'+h;
        if(Object.hasOwn(pages[size]??{},key))continue;
        const start=chain.length-Math.abs(length);
        const owner=digest(chain);
        if(!files.has(owner)){
          cost??=deflateRawSync(chain).length;
          if(cost>archiveLimit-archiveBytes)continue;
          archiveBytes+=cost;
          const id=files.size;
          await writeFile(join(stage,'astc-'+id+'.data'),chain,{flag:'wx'});
          files.set(owner,id);
          bytes+=chain.length;
        }
        const group=pages[size]??={};
        group[key]=[files.get(owner),start,start ? digest(chain.subarray(start)) : owner];
        logicalBytes+=Math.abs(length);
        chains++;
        peakRms=Math.max(peakRms,rms);
      }
    }
    if(chains)await writeFile(join(stage,'astc-pages.json'),JSON.stringify({version:1,pages})+'\n',{flag:'wx'});
    return {chains,files:files.size,bytes,limit,archiveBytes,archiveLimit,peakRms,saved:logicalBytes-bytes};
  } finally { await rm(temp,{recursive:true,force:true}); }
}
