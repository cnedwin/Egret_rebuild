// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

// Exercise the independently bundled asset-driven entry without Node or browser
// globals in its JS realm. The bridge uses exactly the staged project resources.
const dir=process.argv[2];
if(!dir)throw Error('Supply a prepared portable example directory');
const manifest=JSON.parse(await readFile(path.join(dir,'assets.json'),'utf8'));
const files=new Map();
for(const [name,meta] of Object.entries(manifest)){
  const bytes=await readFile(path.join(dir,meta.resource));
  assert.equal(bytes.length,meta.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256);
  files.set(name,bytes);
}
const requests=new Map();
const ready=Promise.withResolvers();
const bridge={now:()=>0,ready:(width,height)=>ready.resolve([width,height]),fail:ready.reject,
  schedule(){},cancel(){},upload(){throw Error('Expected no atlas upload');},
  readText:(id,name)=>start(id,name,'text'),readBytes:(id,name)=>start(id,name,'bytes'),
  openChunks:(id,name)=>start(id,name,'chunks'),openRangeChunks:(id,name,offset,length)=>start(id,name,'chunks',offset,offset+length),nextChunk:next,
  cancelReadText:id=>requests.delete(id),
  takeTextResult(id){
    const req=requests.get(id),result=req.result;
    if(req.kind!=='chunks')requests.delete(id);
    return result;
  }
};
const context=vm.createContext({EgretApple:bridge,EgretNativePlayer:bridge,atob:undefined});
vm.runInContext('Uint8Array.fromBase64=undefined',context);
function start(id,name,kind,offset=0,end){requests.set(id,{name,kind,offset,end});return next(id);}
function next(id){
  setImmediate(()=>{
    const req=requests.get(id);
    if(!req)return;
    const bytes=files.get(req.name);
    let status='';
    if(!bytes)status='NotFoundError';
    else if(req.kind!=='chunks'&&bytes.length>256*1024)status='RangeError';
    else if(req.kind==='chunks'&&req.offset===(req.end??bytes.length))status='eof';
    else {
      const part=req.kind==='chunks'?bytes.subarray(req.offset,Math.min(req.offset+65536,req.end??bytes.length)):bytes;
      req.offset+=part.length;
      req.result=part.toString(req.kind==='text'?'utf8':'base64');
    }
    if(status)requests.delete(id);
    context.EgretIosScene.textResult(id,status);
  });return true;
}
for(const file of ['bootstrap.js','scene.js'])vm.runInContext(await readFile(path.join(dir,file),'utf8'),context);
assert.deepEqual(await ready.promise,[160,120]);
const scene=context.EgretIosScene;
assert.equal(scene.publish(),true);
const packet=Buffer.from(scene.frame(0));
assert.equal(packet.subarray(0,4).toString(),'EGR2');
assert.equal(packet.readUInt32LE(20),1);
assert.deepEqual([...packet.subarray(25,28)],[0x31,0xac,0x92]);
assert.equal(packet.readFloatLE(32),24);
assert.equal(packet.readFloatLE(36),40);
assert.notDeepEqual(packet,Buffer.from(scene.frame(9)));
const result=await scene.close();
assert.deepEqual(JSON.parse(JSON.stringify(result.assetReceipt)),{label:'白鹭😀',bytes:262147,chunks:5,missing:true,oversize:true,canceled:true,interrupted:true,retried:true,nativeRange:true});
assert.equal(requests.size,0);
console.log('Bundled asset-driven game verified: UTF-8 label, 5 chunks, cancellation, retry and EGR2 color/position.');
