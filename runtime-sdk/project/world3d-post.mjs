// SPDX-License-Identifier: Apache-2.0
// The post descriptor is independent of draw/geometry data. It applies to
// the linear 3D scene only; the subsequent 2D HUD is never tone mapped.
const MAGIC=0x31545350; // PST1
const refuse=reason=>{throw new RangeError('Native World3D post: '+reason);};
function object(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))refuse('invalid option object');
}
function scalar(value,minimum,maximum,label){
  if(typeof value!=='number'||!Number.isFinite(value)||value<minimum||value>maximum)refuse(label);
  return value;
}
export function encodeWorldPost(options, defaultLevels = 4){
  object(options,['exposure','bloom','fxaa','vignette','brightness','contrast','saturation']);
  const {exposure=1,bloom,fxaa=false,vignette=0,brightness=1,contrast=1,saturation=1}=options;
  if(typeof fxaa!=='boolean')refuse('fxaa must be boolean');
  let threshold=0,knee=0,intensity=0,levels=0;
  if(bloom!==undefined){
    object(bloom,['threshold','knee','intensity','levels']);
    threshold=scalar(bloom.threshold??1,0,16,'bloom threshold');
    knee=scalar(bloom.knee??.5,0,1,'bloom knee');
    intensity=scalar(bloom.intensity??.2,0,4,'bloom intensity');
    levels=bloom.levels??defaultLevels;
    if(!Number.isInteger(levels)||levels<1||levels>6)refuse('bloom levels');
  }
  const values=[scalar(exposure,.25,4,'exposure'),threshold,knee,intensity,
    scalar(vignette,0,1,'vignette'),scalar(brightness,0,4,'brightness'),
    scalar(contrast,0,2,'contrast'),scalar(saturation,0,2,'saturation')];
  const bytes=new Uint8Array(48),v=new DataView(bytes.buffer);
  [MAGIC,(bloom===undefined?0:1)|(fxaa?2:0),levels,0].forEach((n,i)=>v.setUint32(4*i,n,true));
  values.forEach((n,i)=>v.setFloat32(16+4*i,n,true));
  return bytes;
}
