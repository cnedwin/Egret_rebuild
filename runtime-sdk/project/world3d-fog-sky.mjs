// SPDX-License-Identifier: Apache-2.0
import {CubeTexture3D} from '@egret/engine/world3d';
export const FOG2=0x32474f46,SKY1=0x31594b53;
function reject(reason){throw new RangeError('Native World3D environment: '+reason);}
/** The old LIT1 retains color and participation; the new typed lane identifies the linear distance curve. */
export function encodeWorldLinearFog(fog){
  if(fog?.kind!=='linear')return undefined;
  if(typeof fog.near!=='number'||typeof fog.far!=='number')reject('linear fog requires finite ordered distances');
  const near=Math.fround(fog.near),far=Math.fround(fog.far);
  if(!Number.isFinite(near)||!Number.isFinite(far)||near<0||far<=near)reject('linear fog requires finite ordered distances');
  const bytes=new Uint8Array(20),view=new DataView(bytes.buffer);
  view.setUint32(0,FOG2,true);view.setUint32(4,20,true);view.setFloat32(8,near,true);view.setFloat32(12,far,true);
  return bytes;
}
/** One shared image identity drives lighting and visible cube, with an independent background intensity. */
export function encodeWorldSky(scene){
  if(scene.background===undefined||Array.isArray(scene.background))return undefined;
  if(!(scene.background instanceof CubeTexture3D)||scene.background!==scene.environment||scene.background.isDisposed)
    reject('sky background requires the same shared live environment cube');
  const intensity=scene.backgroundIntensity;
  if(typeof intensity!=='number'||!Number.isFinite(intensity)||intensity<0||intensity>16)reject('invalid sky background intensity');
  const bytes=new Uint8Array(16),view=new DataView(bytes.buffer);
  view.setUint32(0,SKY1,true);view.setUint32(4,16,true);view.setFloat32(8,intensity,true);
  return bytes;
}
