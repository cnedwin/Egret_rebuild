// SPDX-License-Identifier: Apache-2.0
import {InstancedMesh3D} from '@egret/engine/world3d';
export const TRN1=0x314e5254;
const HEADER=24,ROW=16,MAX_ROWS=256,MAX_DRAWS=4096;
const refuse=reason=>{throw new RangeError('Native World3D thin transmission: '+reason);};
const finite=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(Math.fround(x))&&x>=lo&&x<=hi;
/** Ordinary thin dielectric glass may sample only the immutable pass color.
 * A separate built-in-water profile owns depth, wave hooks and volumes. */
export function nativeThinTransmissionRow({mesh,material:m}){
  if(m.transmission===0)return undefined;
  if(mesh instanceof InstancedMesh3D||mesh.skeleton||mesh.castShadow||m.shading!=='standard'||m.side!=='front'||
    m.alphaMode!=='blend'||m.blending!=='normal'||m.depthWrite!==false||m.depthTest!==true||
    m.thickness!==0||m.softness!==0||m.metallic!==0||m.attenuationDistance!==Infinity||
    m.attenuationColor?.length!==3||Array.from(m.attenuationColor).some(x=>x!==1)||
    m.map||m.normalMap||m.metallicRoughnessMap||m.emissiveMap||m.occlusionMap||m.lightMap||m.reflectionMap||
    m.shader||m.billboard||m.screenSpace||m.vertexColors||m.flatShading||m.wireframe||m.sheen||m.clearcoat||
    !m.toneMapped||!finite(m.transmission,.0001,1)||!finite(m.ior,1,3)||!finite(m.opacity,0,1))
    refuse('unsupported rigid thin-glass material policy');
  return {transmission:m.transmission,ior:m.ior};
}
/** Draw indices are the shared main/mirror union. Prefix counts instead address
 * their actual per-view ordered list; the mirror list need not be index-sorted. */
export function encodeThinTransmissionPlan(items,mainOpaqueCount,mainVisibleCount,mirrorDraws=[],mirrorOpaqueCount=0,waterRows=new Set()){
  const count=items?.length,integer=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi;
  if(!Array.isArray(items)||!integer(count,0,MAX_DRAWS)||
    !integer(mainOpaqueCount,0,count)||!integer(mainVisibleCount,mainOpaqueCount,count)||
    !Array.isArray(mirrorDraws)||mirrorDraws.length>MAX_DRAWS||
    !integer(mirrorOpaqueCount,0,mirrorDraws.length)||mirrorDraws.some(x=>!integer(x,0,count-1))||
    new Set(mirrorDraws).size!==mirrorDraws.length)refuse('invalid draw boundaries');
  const mirrorPositions=new Map(mirrorDraws.map((v,i)=>[v,i])),rows=new Map();
  for(let index=0;index<count;index++){
    if(waterRows.has(index))continue;
    const row=nativeThinTransmissionRow(items[index]);if(!row)continue;
    const mirrorPosition=mirrorPositions.get(index),inMain=index<mainVisibleCount,inMirror=mirrorPosition!==undefined;
    if((inMain&&index<mainOpaqueCount)||(inMirror&&mirrorPosition<mirrorOpaqueCount)||(!inMain&&!inMirror))
      refuse('thin glass must belong to the declared transparent order');
    if(rows.size>=MAX_ROWS)refuse('too many visible thin-glass draws');
    rows.set(index,row);
  }
  if(!rows.size)return {rows,bytes:undefined};
  const bytes=new Uint8Array(HEADER+ROW*rows.size),v=new DataView(bytes.buffer);
  [TRN1,bytes.length,mainOpaqueCount,mirrorOpaqueCount,rows.size,0].forEach((n,i)=>v.setUint32(i*4,n,true));
  let at=HEADER;
  for(const [index,row] of rows){
    v.setUint32(at,index,true);v.setFloat32(at+8,row.transmission,true);v.setFloat32(at+12,row.ior,true);at+=ROW;
  }
  return {rows,bytes};
}
