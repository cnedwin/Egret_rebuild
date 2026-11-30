// SPDX-License-Identifier: Apache-2.0
const dimension=value=>Number.isInteger(value)&&value>0&&value<=4096;
const reject=reason=>{throw new RangeError('Native World3D scene scale: '+reason);};
export function validateWorldSceneScale(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['width','height','pixelWidth','pixelHeight'].includes(k)))
    reject('expected explicit target dimensions');
  const {width,height,pixelWidth,pixelHeight}=value;
  if(![width,height,pixelWidth,pixelHeight].every(dimension)||width>pixelWidth||height>pixelHeight||
      Math.abs(width*pixelHeight-height*pixelWidth)>pixelWidth+pixelHeight)
    reject('invalid scale dimensions or aspect');
  return {width,height,pixelWidth,pixelHeight};
}
/** Resolve a requested scene pixels-per-DP ratio against a real measured native surface. */
export function nativeWorldSceneScale(viewport,ratio) {
  const {width,height,pixelWidth,pixelHeight,pixelRatio}=viewport??{};
  if(!Number.isFinite(width)||width<=0||!Number.isFinite(height)||height<=0||
    !dimension(pixelWidth)||!dimension(pixelHeight)||!Number.isFinite(pixelRatio)||pixelRatio<=0||pixelRatio>16||
    Math.abs(width*pixelRatio-pixelWidth)>.05||Math.abs(height*pixelRatio-pixelHeight)>.05)reject('invalid measured viewport');
  if(!Number.isFinite(ratio)||ratio<=0||ratio>pixelRatio)reject('requested ratio exceeds measured density');
  return Object.freeze(validateWorldSceneScale({width:Math.max(1,Math.floor(width*ratio+1e-6)),
    height:Math.max(1,Math.floor(height*ratio+1e-6)),pixelWidth,pixelHeight}));
}
export function encodeWorldSceneScale(value) {
  const {width,height,pixelWidth,pixelHeight}=validateWorldSceneScale(value);
  const bytes=new Uint8Array(24),v=new DataView(bytes.buffer);
  [0x314c5352,width,height,pixelWidth,pixelHeight,0].forEach((word,i)=>v.setUint32(i*4,word,true));
  return bytes;
}
