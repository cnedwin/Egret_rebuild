// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeCodedColorFrame,codedColorBody,validateCodedColorCapture} from './coded-color-frame.mjs';

function frame(alpha,format=0x32524745,id=42){
  const bytes=new Uint8Array(24),v=new DataView(bytes.buffer);
  [format,id,32,24,alpha,0].forEach((n,i)=>v.setUint32(i*4,n,true));return bytes;
}
test('coded color envelope retains nested frame ID, actual dimensions and clear semantics',()=>{
  for(const alpha of [0,255]){
    const body=frame(alpha),wrapped=encodeCodedColorFrame(body,alpha);
    assert.equal(Buffer.from(wrapped.subarray(0,4)).toString(),'CBR1');
    assert.deepEqual(codedColorBody(wrapped,alpha),body);
    assert.throws(()=>codedColorBody(wrapped,255-alpha),/alpha/);
    const malformed=wrapped.slice();new DataView(malformed.buffer).setUint32(4,43,true);
    assert.throws(()=>codedColorBody(malformed,alpha),/identity/);
  }
  assert.throws(()=>encodeCodedColorFrame(frame(0,0x36524745),0),/EGR2/);
});
test('coded color profile refuses non-normal blend or isolated/affine effect draws, permits actual vertex-light geometry',()=>{
  const capture={commands:[{kind:'mesh',materialIndex:0}],materials:[{blend:'normal'}]};
  assert.doesNotThrow(()=>validateCodedColorCapture(capture));
  assert.throws(()=>validateCodedColorCapture({...capture,materials:[{blend:'add-accumulate'}]}),/normal/);
  assert.throws(()=>validateCodedColorCapture({...capture,commands:[{kind:'barrier',effect:{blurRadius:2}}]}),/effect/);
});
