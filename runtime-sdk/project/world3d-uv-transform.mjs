// SPDX-License-Identifier: Apache-2.0
// Native World3D must follow Egret Web's one UV0 transform per material.
// The base map defines it; all UV0 material inputs share the same varying.
import {Texture3D} from '@egret/engine/world3d';

export const UVT1=0x31545655;
const HEADER=12,ROW=28,MAX_ROWS=1024,MAX_DRAWS=4096;
const SECONDARY=['metallicRoughnessMap','normalMap','emissiveMap','occlusionMap'];
const refuse=reason=>{throw new RangeError('Native World3D UV transform: '+reason);};

function validateMap(map){
  if(!(map instanceof Texture3D)||map.isDisposed)refuse('expected a live Texture3D');
  if(map.channel!==0)refuse('UV0 only; UV1 is not admitted');
  if(![map.rotation,...map.offset,...map.repeat].every(Number.isFinite))
    refuse('finite base and secondary texture parameters required');
}

/**
 * Capture the exact authored affine used by the WebGL2 and WebGPU material
 * paths. A missing transform means identity: no wire row is required.
 */
export function worldUvTransform(material){
  if(!material||typeof material!=='object')refuse('material required');
  for(const semantic of SECONDARY){
    const map=material[semantic];
    if(map===undefined)continue;
    validateMap(map);
    // Secondary maps read the base transform, not their own transform. Do
    // not silently accept a separately authored transform or texture channel.
    if(map.hasTransform)refuse('independent secondary-map transform is not admitted');
  }
  const map=material.map;
  if(map===undefined)return undefined;
  validateMap(map);
  if(!map.hasTransform)return undefined;
  const c=Math.cos(map.rotation),s=Math.sin(map.rotation),[rx,ry]=map.repeat,[tx,ty]=map.offset;
  const values=Float32Array.of(c*rx,-s*ry,tx,s*rx,c*ry,ty);
  if(!values.every(Number.isFinite))refuse('finite float32 affine required');
  // A float32 identity also requires no row. Canonical zero avoids signing
  // different byte images for +0 and -0 with identical sampling.
  for(let i=0;i<values.length;i++)if(values[i]===0)values[i]=0;
  if(values[0]===1&&values[1]===0&&values[2]===0&&values[3]===0&&values[4]===1&&values[5]===0)
    return undefined;
  return values;
}

/** Sparse UVT1 rows follow the final draw table, including shadow-only rows. */
export function encodeWorldUvTransforms(items){
  if(!Array.isArray(items)||items.length>MAX_DRAWS)refuse('draw budget exceeded');
  const rows=[];
  for(let draw=0;draw<items.length;draw++){
    const affine=worldUvTransform(items[draw]?.material);
    if(affine===undefined)continue;
    if(rows.length>=MAX_ROWS)refuse('row budget exceeded');
    rows.push({draw,affine});
  }
  if(!rows.length)return undefined;
  const bytes=new Uint8Array(HEADER+ROW*rows.length),view=new DataView(bytes.buffer);
  [UVT1,bytes.length,rows.length].forEach((word,i)=>view.setUint32(4*i,word,true));
  rows.forEach(({draw,affine},i)=>{
    const at=HEADER+i*ROW;
    view.setUint32(at,draw,true);
    affine.forEach((value,lane)=>view.setFloat32(at+4+lane*4,value,true));
  });
  return bytes;
}
