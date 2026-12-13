// SPDX-License-Identifier: Apache-2.0
// Native world-only ETC2/EAC RGBA8 mip packet. No renderer or DOM import.
const MAGIC=0x31504345,HEADER=20;
// Only engine-captured packets can reproduce the original after dropping levels.
const immutableChains = new WeakMap();
export const MAX_ETC2_PACKET_BYTES=6*1024*1024;
const dimension=n=>Number.isInteger(n)&&n>=1&&n<=4096;
function refuse(detail){throw new RangeError('Native ETC2 RGBA8 page: '+detail);}
export function etc2Layout(width,height){
 if(!dimension(width)||!dimension(height)||width*height*4>16*1024*1024)refuse('dimensions or logical page budget');
 const levels=[];let w=width,h=height,total=0;
 for(;;){const bytes=Math.ceil(w/4)*Math.ceil(h/4)*16;levels.push(Object.freeze({width:w,height:h,bytes,offset:HEADER+total}));total+=bytes;
  if(w===1&&h===1)break;w=Math.max(1,w>>1);h=Math.max(1,h>>1);}
 if(total+HEADER>MAX_ETC2_PACKET_BYTES)refuse('compressed packet exceeds budget');
 return Object.freeze({width,height,levels:Object.freeze(levels),levelCount:levels.length,payloadBytes:total,logicalBytes:width*height*4});
}
export function inspectEtc2Packet(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<HEADER||bytes.length>MAX_ETC2_PACKET_BYTES)refuse('packet size');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(v.getUint32(0,true)!==MAGIC)refuse('packet identifier');
 const layout=etc2Layout(v.getUint32(4,true),v.getUint32(8,true)),roles=v.getUint32(16,true);
 if(v.getUint32(12,true)!==layout.levelCount||bytes.length!==HEADER+layout.payloadBytes)refuse('incomplete or excessive mip chain');
 if(roles<1||roles>3)refuse('world texture roles');
 return Object.freeze({...layout,roles});
}
/** Capture the authored source once. Each publication borrows a fresh owned
 * packet, so neither mutable source levels nor a failed bridge can alter recovery. */
export function createPortableCompressedPage(slot,source,{worldColor=false,worldData=false}={}){
 if(!Number.isInteger(slot)||slot<1||slot>255)refuse('slot');
 if(typeof worldColor!=='boolean'||typeof worldData!=='boolean'||(!worldColor&&!worldData))refuse('explicit world texture role');
 if(!source||source.format!=='etc2-rgba8'||!Array.isArray(source.levels))refuse('expected ETC2 RGBA8 source');
 const layout=etc2Layout(source.width,source.height);
 if(source.levels.length!==layout.levelCount)refuse('complete mip chain required');
 const packet=new Uint8Array(HEADER+layout.payloadBytes),v=new DataView(packet.buffer);
 [MAGIC,layout.width,layout.height,layout.levelCount,Number(worldColor)|Number(worldData)<<1].forEach((n,i)=>v.setUint32(4*i,n,true));
 layout.levels.forEach((level,i)=>{const bytes=source.levels[i];if(!(bytes instanceof Uint8Array)||bytes.length!==level.bytes)refuse('invalid mip level length');packet.set(bytes,level.offset);});
 const page = Object.freeze({slot,source,width:layout.width,height:layout.height,compression:'etc2-rgba8',worldColor,worldData,pixels:()=>packet.slice()});
 immutableChains.set(page,{layout,packet});
 return page;
}

export function capturedEtc2Layout(page) { return immutableChains.get(page)?.layout; }

/** Publish one complete ECP1 chain from the immutable capture, without decoding or copying discarded levels. */
export function capturedEtc2Packet(page, first) {
  const chain = immutableChains.get(page);
  if (!chain || !Number.isInteger(first) || first < 0 || first > 2) refuse('missing captured level');
  const {layout, packet} = chain, level = layout.levels[first];
  if (!level || (first && Math.min(level.width, level.height) < 256)) refuse('invalid resident level');
  if (!first) return packet.slice();
  const tail = packet.slice(level.offset - HEADER);
  tail.set(packet.subarray(0, HEADER));
  const view = new DataView(tail.buffer);
  view.setUint32(4, level.width, true);
  view.setUint32(8, level.height, true);
  view.setUint32(12, layout.levelCount - first, true);
  return tail;
}
