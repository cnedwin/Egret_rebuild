// SPDX-License-Identifier: Apache-2.0
import {isBuiltinWaterMaterial3D,InstancedMesh3D,mat4Invert} from '@egret/engine/world3d';

import {nativeThinTransmissionRow} from './world3d-thin-transmission.mjs';

const MAGIC=0x31544157,HEADER=160,ROW=104,MAX=8;
const refuse=reason=>{throw new RangeError('Native Water3D: '+reason);};
const number=(n,min,max)=>typeof n==='number'&&Number.isFinite(Math.fround(n))&&n>=min&&n<=max;
const matrix=m=>m?.length===16&&Array.from(m).every(n=>number(n,-1e20,1e20));

/** No untrusted shader can request opaque scene resources. Only exact built-in water
 * source and its original material policy are admitted; uniform values remain dynamic. */
export function nativeWaterRow(item,thinTransmission=false){
  const {material:m,mesh}=item;
  if(!isBuiltinWaterMaterial3D(m)){
    if(thinTransmission&&m.transmission>0){nativeThinTransmissionRow(item);return undefined;}
    if(m.transmission>0||m.softness>0)refuse('only the built-in water material may read opaque scene color and depth');
    return undefined;
  }
  if(mesh instanceof InstancedMesh3D||mesh.skeleton||mesh.castShadow||m.shading!=='standard'||m.side!=='double'||
    m.alphaMode!=='opaque'||m.opacity!==1||!m.depthTest||!m.depthWrite||m.blending!=='normal'||m.billboard||m.screenSpace||
    m.metallic!==0||m.map||m.normalMap||m.metallicRoughnessMap||m.emissiveMap||m.occlusionMap||
    !number(m.transmission,.0001,1)||!number(m.ior,1,3)||!number(m.thickness,0,128)||
    !number(m.attenuationDistance,.0001,1e5)||!number(m.softness,.0001,128)||
    m.attenuationColor.length!==3||!Array.from(m.attenuationColor).every(n=>number(n,0,1)))
    refuse('unsupported rigid water material policy');
  const u=m.shader.uniforms;
  const bounds=[[-1e9,1e9],[-512,512],[.0001,1e5],[-512,512],[-1,1],[-1,1],[0,1],[0,64],[.0001,1e5],[0,64],[0,0],[0,0],[0,128],[0,1],[0,16],[.0001,1e5]];
  if(!(u instanceof Float32Array)||u.length!==16||!bounds.every(([a,b],i)=>number(u[i],a,b))||
    Math.abs(Math.hypot(u[4],u[5])-1)>1e-3)refuse('invalid built-in water uniforms');
  return {values:[m.transmission,m.ior,m.thickness,m.attenuationDistance,m.softness,...m.attenuationColor,...u]};
}

export function encodeWorldWater(items,opaqueCount,activeCount,camera,mirrorTone,thinTransmission=false){
  if(!Number.isInteger(opaqueCount)||opaqueCount<0||opaqueCount>activeCount||activeCount>items.length)refuse('invalid opaque draw boundary');
  const rows=new Map();
  items.forEach((item,index)=>{
    const row=nativeWaterRow(item,thinTransmission);
    if(row){
      if(index<opaqueCount||index>=activeCount)refuse('water belongs to the main transparent order only');
      if(rows.size>=MAX)refuse('too many simultaneously visible water draws');
      rows.set(index,row);
    }
  });
  // The copy of the opaque depth is equivalent to the browser's depth prepass for
  // these admitted triangles. A billboard or a custom fragment discard would
  // make the depth source different; refuse rather than silently alter shores.
  if(rows.size&&items.slice(0,opaqueCount).some(({material:m})=>m.billboard||m.screenSpace||
    Boolean(m.shader)))refuse('opaque scene is not equivalent to the solid depth prepass');
  const tone=mirrorTone?.mode??0,exposure=mirrorTone?.exposure??1;
  if(![0,1,2].includes(tone)||!number(exposure,.25,4)||(tone===0&&exposure!==1))refuse('invalid mirror tone mapping');
  if(!rows.size&&!tone)return {rows,bytes:undefined};
  const inverse=new Float32Array(16);
  if(!matrix(camera.viewMatrix)||!mat4Invert(inverse,camera.projectionMatrix)||!matrix(inverse))refuse('singular camera');
  const bytes=new Uint8Array(HEADER+ROW*rows.size),v=new DataView(bytes.buffer);
  [MAGIC,bytes.length,opaqueCount,rows.size,tone,0].forEach((n,i)=>v.setUint32(i*4,n,true));v.setFloat32(24,exposure,true);
  camera.viewMatrix.forEach((n,i)=>v.setFloat32(32+4*i,n,true));inverse.forEach((n,i)=>v.setFloat32(96+4*i,n,true));
  let at=HEADER;
  for(const [index,row] of rows){v.setUint32(at,index,true);row.values.forEach((n,i)=>v.setFloat32(at+4+4*i,n,true));at+=ROW;}
  return {rows,bytes};
}
