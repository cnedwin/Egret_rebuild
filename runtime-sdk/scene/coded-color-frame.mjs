// SPDX-License-Identifier: Apache-2.0
// An explicit display-code blend space, not a new texture/page format. The
// inner captured geometry and material input retain the existing linear-PMA
// color recipe; the actual renderer converts each finished fragment.
export const CODED_COLOR_MAGIC=0x31524243;
const HEADER=24,MAX_BODY=24+4096*88;
const formats=new Set([0x32524745,0x33524745,0x34524745,0x35524745]);
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const refuse=reason=>new RangeError('Native sRGB-coded UI: '+reason);
function inner(body,alpha){
  if(!(body instanceof Uint8Array)||body.length<HEADER||body.length>MAX_BODY||!formats.has(view(body).getUint32(0,true)))
    throw refuse('EGR2–5 project frame required');
  if((alpha!==0&&alpha!==255)||body[16]!==alpha)throw refuse('wrong clear alpha');
  return view(body);
}
export function validateCodedColorCapture(frame){
  if(!frame||!Array.isArray(frame.commands)||!Array.isArray(frame.materials))throw refuse('invalid capture');
  for(const cmd of frame.commands){
    if(cmd.kind==='barrier'){
      if(cmd.effect!==undefined||cmd.reason==='effect-enter'||cmd.reason==='effect-exit')throw refuse('isolated effect unavailable');
    }else if(frame.materials[cmd.materialIndex]?.blend!=='normal')throw refuse('normal blend required');
  }
}
export function encodeCodedColorFrame(body,alpha){
  const header=inner(body,alpha),packet=new Uint8Array(HEADER+body.length),v=view(packet);
  [CODED_COLOR_MAGIC,header.getUint32(4,true),packet.length,body.length,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));
  packet.set(body,HEADER);return packet;
}
export function codedColorBody(packet,alpha){
  if(!(packet instanceof Uint8Array)||packet.length<2*HEADER||packet.length>HEADER+MAX_BODY)
    throw refuse('invalid envelope length');
  const v=view(packet);
  if(v.getUint32(0,true)!==CODED_COLOR_MAGIC||v.getUint32(8,true)!==packet.length||
    v.getUint32(12,true)!==packet.length-HEADER||v.getUint32(16,true)||v.getUint32(20,true))throw refuse('invalid envelope');
  const body=packet.subarray(HEADER),header=inner(body,alpha);
  if(header.getUint32(4,true)!==v.getUint32(4,true))throw refuse('frame identity mismatch');
  return body;
}
