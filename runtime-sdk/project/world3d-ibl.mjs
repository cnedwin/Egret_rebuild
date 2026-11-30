// SPDX-License-Identifier: Apache-2.0
import {CubeTexture3D,isTexturePixels3D} from '@egret/engine/world3d';

const MAGIC=0x314c4249,HEADER=60,ROW=8;
const reject=reason=>{throw new RangeError('Native World3D IBL: '+reason);};
const positiveWord=value=>Number.isInteger(value)&&value>0&&value<=0xffffffff;
const intensity=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=16;

export function validateIblCube(cube){
  if(!(cube instanceof CubeTexture3D)||cube.isDisposed||!positiveWord(cube.id)||!positiveWord(cube.version))
    reject('expected a live identified environment cube');
  if(cube.wrapS!=='clamp'||cube.wrapT!=='clamp'||cube.flipY!==false||cube.channel!==0||cube.anisotropy!==1||
      !['srgb','linear'].includes(cube.colorSpace)||!['nearest','linear'].includes(cube.magFilter)||
      !['nearest','linear'].includes(cube.minFilter)||typeof cube.mipmaps!=='boolean')
    reject('unsupported cube sampler or source orientation');
  const faces=cube.faces;
  if(faces.length!==6||faces.some(f=>!isTexturePixels3D(f)||!positiveWord(f.width)||f.width!==f.height))
    reject('six square straight CPU RGBA faces are required');
  const edge=faces[0].width;
  if(edge>1024||(edge&(edge-1))!==0)reject('cube edge must be power-of-two and at most 1024');
  if(faces.some(f=>f.width!==edge||f.height!==edge||f.data.byteLength!==edge*edge*4))
    reject('cube faces must share the same square dimensions and exact RGBA bytes');
  return {edge,faces,colorSpace:cube.colorSpace,flags:Number(cube.colorSpace==='srgb')|
    (Number(cube.mipmaps)<<1)|(Number(cube.magFilter==='linear')<<2)|(Number(cube.minFilter==='linear')<<3)};
}

/** One cube is a scene resource; per-material rows follow the final main/mirror draw table. */
export function encodeWorldIbl(scene,items,pages,dataPages){
  const cube=scene.environment;if(cube===undefined)return undefined;
  const {edge,faces,colorSpace,flags}=validateIblCube(cube);
  if(!intensity(scene.environmentIntensity))reject('invalid scene environment intensity');
  if(items.length>4096)reject('IBL draw budget');
  const table=colorSpace==='srgb'?pages:dataPages;
  const slots=faces.map(source=>{
    const slot=table?.get(source);
    if(!Number.isInteger(slot)||slot<1||slot>255)reject('environment face has no live page for its color space');
    return slot;
  });
  const bytes=new Uint8Array(HEADER+items.length*ROW),v=new DataView(bytes.buffer);
  [MAGIC,bytes.length,cube.id,cube.version,edge,flags].forEach((value,i)=>v.setUint32(i*4,value,true));
  v.setFloat32(24,scene.environmentIntensity,true);
  slots.forEach((slot,i)=>v.setUint32(28+i*4,slot,true));v.setUint32(52,items.length,true);
  items.forEach(({material},i)=>{
    const unlit=material.shading==='unlit',value=unlit?0:material.environmentIntensity;
    if(!intensity(value))reject('invalid material environment intensity');
    // A declared planar reflection source suppresses environment specular,
    // even if its current strength is zero or the receiver has no draw in a mirror.
    v.setFloat32(HEADER+i*ROW,value,true);
    v.setUint32(HEADER+i*ROW+4,!unlit&&material.reflectionMap?1:0,true);
  });
  return bytes;
}
