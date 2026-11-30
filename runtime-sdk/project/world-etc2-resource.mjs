// SPDX-License-Identifier: Apache-2.0
import {isKtx23D,parseKtx23D} from '@egret/engine/world3d';
import {etc2Layout,createPortableCompressedPage} from './world-etc2-packet.mjs';
export {createPortableCompressedPage};
const MAX_FILE=8*1024*1024;
function refuse(detail){throw new RangeError('Native ETC2 KTX2: '+detail);}
function validateDirect(bytes){
 if(!isKtx23D(bytes)||bytes.length<80)refuse('header');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),word=at=>v.getUint32(at,true);
 if(![151,152].includes(word(12))||word(16)!==1||word(28)!==0||word(32)!==0||word(36)!==1||word(44)!==0)refuse('only direct 2D ETC2 RGBA8 without supercompression');
 const layout=etc2Layout(word(20),word(24)),end=80+24*layout.levelCount;
 if(word(40)!==layout.levelCount||end>bytes.length)refuse('complete mip level index');
 const ranges=[];
 function range(start,length){if(!Number.isSafeInteger(start)||!Number.isSafeInteger(length)||start<end||length<=0||length>bytes.length-start)refuse('level or metadata range');ranges.push([start,start+length]);}
 // Known Vulkan format defines the block layout. Optional metadata cannot
 // alias the header, another range or any payload bytes.
 for(const [start,length] of [[word(48),word(52)],[word(56),word(60)]])if(length)range(start,length);
 if(v.getBigUint64(64,true)!==0n||v.getBigUint64(72,true)!==0n)refuse('unexpected supercompression data');
 for(const [i,level] of layout.levels.entries()){
  const at=80+i*24,start=Number(v.getBigUint64(at,true)),length=Number(v.getBigUint64(at+8,true));
  if(length!==level.bytes||v.getBigUint64(at+16,true)!==BigInt(length))refuse('invalid level size');range(start,length);
 }
 ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)if(ranges[i][0]<ranges[i-1][1])refuse('overlapping level or metadata range');
}
/** Obtain a bounded pre-compressed mip chain through the existing cancelable asset stream. */
export async function loadPortableKtx2Page(assets,path,{slot,worldColor=false,worldData=false,signal}={}){
 signal?.throwIfAborted();const chunks=[];let total=0;
 for await(const chunk of assets.readChunks(path,signal)){
  signal?.throwIfAborted();if(!(chunk instanceof Uint8Array)||!chunk.length||chunk.length>MAX_FILE-total)refuse('asset exceeds 8 MiB');
  chunks.push(chunk.slice());total+=chunk.length;
 }
 signal?.throwIfAborted();const bytes=new Uint8Array(total);let at=0;
 for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}chunks.length=0;
 validateDirect(bytes);const result=await parseKtx23D(bytes);signal?.throwIfAborted();
 const page=createPortableCompressedPage(slot,result.source,{worldColor,worldData});
 return Object.freeze({page,source:result.source,colorSpace:result.colorSpace});
}
