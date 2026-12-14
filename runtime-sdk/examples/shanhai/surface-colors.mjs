// SPDX-License-Identifier: Apache-2.0
// Rigid Shanhai batches carry three linear channels. The normalized wire
// must distinguish foliage, hot windows, foam and cliff tags above one.
// A power of two preserves their float32 values. Restore base illumination
// via material gain, and restore the unlit data in the two shader stages.
const scaled=new WeakSet();
export function surfaceColors(material,colors) {
  if(!material.shader?.glsl?.includes('customSurface('))return colors;
  const data=new Float32Array(colors.length);
  for(let i=0;i<colors.length;i++) {
    const value=colors[i];
    if(!(value>=0&&value<=16))throw RangeError('Shanhai surface color out of range');
    data[i]=value/16;
  }
  if(!scaled.has(material)){
    for(let i=0;i<3;i++)material.color[i]*=16;
    scaled.add(material);
  }
  return data;
}
