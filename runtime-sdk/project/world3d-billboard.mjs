// SPDX-License-Identifier: Apache-2.0
// A billboard is a material draw property, not a new resident mesh. Carry
// only immutable per-view camera axes and the bounded per-draw sprite state.
import {Camera3D,Mesh3D,GpuParticles3D,SkinnedInstancedMesh3D} from '@egret/engine/world3d';

export const BIL1=0x314c4942;
const HEADER=88,ROW=12,MAX_ROWS=2048,MAX_DRAWS=4096;
const EPSILON=1e-4;
const refuse=reason=>{throw new RangeError('Native World3D billboard: '+reason);};
const finite=value=>typeof value==='number'&&Number.isFinite(Math.fround(value));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

/**
 * Web uses the viewing camera's right/up/back axes. Read the already updated
 * matrices, rather than deriving orientation from projection or world axes.
 * Require a proper rigid camera: this keeps view-space expansion and the two
 * Web backends' inverse/transpose formulations equivalent.
 */
export function nativeBillboardAxes(camera){
  if(!(camera instanceof Camera3D))refuse('actual rigid camera required');
  const {viewMatrix:v,matrixWorld:w}=camera;
  if(v.length!==16||w.length!==16||!v.every(finite)||!w.every(finite)||
      v[3]!==0||v[7]!==0||v[11]!==0||v[15]!==1||w[3]!==0||w[7]!==0||w[11]!==0||w[15]!==1)
    refuse('updated rigid camera matrices required');
  const axes=[[v[0],v[4],v[8]],[v[1],v[5],v[9]],[v[2],v[6],v[10]]];
  const [right,up,back]=axes;
  const cross=[right[1]*up[2]-right[2]*up[1],right[2]*up[0]-right[0]*up[2],right[0]*up[1]-right[1]*up[0]];
  if(axes.some(axis=>Math.abs(dot(axis,axis)-1)>EPSILON)||
      Math.abs(dot(right,up))>EPSILON||Math.abs(dot(right,back))>EPSILON||Math.abs(dot(up,back))>EPSILON||
      Math.abs(dot(cross,back)-1)>EPSILON)
    refuse('rigid camera axes must be orthonormal and right-handed');
  const eye=w.subarray(12,15);
  const tolerance=EPSILON+Math.max(...eye.map(Math.abs))*2e-6;
  if(axes.some((axis,i)=>Math.abs(dot(axis,eye)+v[12+i])>tolerance))
    refuse('rigid camera eye does not match its captured view');
  // GLES/Metal derive the same negative view depth from back and this
  // already captured eye. Do not normalize away authored float32 values.
  return Float32Array.from(axes.flat(),value=>value===0?0:value);
}

/** Validate ordinary rigid or CPU-instanced billboard material state. */
export function nativeBillboardRow(item){
  const {mesh,material}=item??{};
  if(!material||typeof material!=='object')refuse('material required');
  if(material.billboard!==true){
    if(material.billboard!==false)refuse('boolean billboard state required');
    return undefined;
  }
  if(!(mesh instanceof Mesh3D))refuse('indexed mesh required');
  if(mesh instanceof GpuParticles3D)refuse('GPU particle simulation is not admitted');
  if(mesh.skeleton||mesh instanceof SkinnedInstancedMesh3D)refuse('skinning is not admitted');
  if(material.shader)refuse('custom shader hooks are not admitted');
  if(material.screenSpace)refuse('screen-space material is not a world billboard');
  if(material.shading!=='unlit'&&material.shading!=='standard')refuse('Standard or Unlit material required');
  // Both Web renderers disable cull for a billboard. Double-side is the
  // existing native state with matching facing-normal semantics.
  if(material.side!=='double')refuse('double-sided billboard required');
  if(!finite(material.rotation)||Math.abs(material.rotation)>65536)refuse('finite bounded rotation required');
  if(typeof material.sizeAttenuation!=='boolean')refuse('boolean size attenuation required');
  return {rotation:Math.fround(material.rotation),flags:Number(material.sizeAttenuation)};
}

/**
 * Main and optional mirror axes come from their own actual cameras.
 * A shared draw row can reference either pass without rewriting its model,
 * active instance matrices, geometry, palette or the acknowledged recovery.
 */
export function encodeWorldBillboards(items,camera,mirrorCamera){
  if(!Array.isArray(items)||items.length>MAX_DRAWS)refuse('draw budget exceeded');
  const rows=[];
  for(let draw=0;draw<items.length;draw++){
    const row=nativeBillboardRow(items[draw]);
    if(row===undefined)continue;
    if(rows.length>=MAX_ROWS)refuse('row budget exceeded');
    rows.push({draw,...row});
  }
  if(!rows.length)return undefined;
  const main=nativeBillboardAxes(camera);
  const mirror=mirrorCamera===undefined?undefined:nativeBillboardAxes(mirrorCamera);
  const bytes=new Uint8Array(HEADER+ROW*rows.length),view=new DataView(bytes.buffer);
  [BIL1,bytes.length,rows.length,Number(mirror!==undefined)].forEach((word,i)=>view.setUint32(4*i,word,true));
  main.forEach((value,lane)=>view.setFloat32(16+4*lane,value,true));
  mirror?.forEach((value,lane)=>view.setFloat32(52+4*lane,value,true));
  rows.forEach(({draw,rotation,flags},i)=>{
    const at=HEADER+i*ROW;
    view.setUint32(at,draw,true);view.setFloat32(at+4,rotation,true);view.setUint32(at+8,flags,true);
  });
  return bytes;
}
