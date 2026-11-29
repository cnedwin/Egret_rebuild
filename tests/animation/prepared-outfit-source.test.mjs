// SPDX-License-Identifier: Apache-2.0
// Supplied public PNG ports prove controlled orchestration, never native decoding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createAssetRef, isTexture } from '@egret/engine';
import { PINS, bytes, deferred, observe, hasCode, fixture, baseline, factory, withSource, load, idle } from '../helpers/prepared-outfit-source-fixture.mjs';

// A bypassed genuine provider, changed receiver or missing retirement breaks this control.
test('PGS00 genuine public fixed PNG provider baseline', {timeout:10000},baseline);

// Missing authentication/evidence or replacement-reader capture breaks real consumer output.
test('PGS01 fixed A-D authenticated evidence and original reader capture', {timeout:10000},async()=>withSource(async(source,f)=>{
  const captured=f.options.readBytes,decode=Object.getOwnPropertyDescriptor(f.ports,'decode'),canvas=Object.getOwnPropertyDescriptor(f.ports,'createCanvas');
  captured.call=captured.apply=()=>{throw new Error('mutable invocation');};f.options.readBytes=()=>{throw new Error('replacement reader');};
  f.ports.decode=f.ports.createCanvas=()=>{throw new Error('replacement PNG operation');};
  try{
  assert.ok(Object.isFrozen(source));assert.ok(Object.isFrozen(source.provider));assert.ok(Object.isFrozen(source.sourceLedger));
  for(const id of ['A','B','C','D']){const c=f.context(),value=await load(source,f,id,c);assert.ok(isTexture(value));assert.equal(f.reads.at(-1).ref,f.refs[id]);assert.equal(f.reads.at(-1).context,c.context);assert.equal(f.reads.at(-1).receiver,f.options);
    const evidence=source.assetEvidence.get(value);assert.ok(Object.isFrozen(evidence));assert.deepEqual(evidence,{assetId:id,...PINS[id],width:16,height:16,contentRevision:'p02-outfits-r1',layoutRevision:'two-layer-r1'});}
  assert.equal(f.decodes.length,4);assert.equal(f.canvasCalls.length,4);assert.ok(f.decodes.every(row=>row.receiver===f.ports));assert.ok(f.canvasCalls.every(row=>row.receiver===f.ports));
  assert.deepEqual(source.snapshot(),{...idle,decodedLiveBytes:4096,liveValues:4});assert.ok(Object.isFrozen(source.snapshot()));
  const closing=source.close();assert.equal(source.close(),closing);await closing;assert.equal(source.snapshot().decodedLiveBytes,4096);
  for(const value of f.values){source.provider.dispose(value);source.provider.dispose(value);}assert.deepEqual(source.snapshot(),{...idle,state:'closed'});
  }finally{Object.defineProperty(f.ports,'decode',decode);Object.defineProperty(f.ports,'createCanvas',canvas);}
}));

// Admitting changed same-size or wrong-length bytes would allow a wrong fixed outfit.
test('PGS02 changed hash and length refuse before decode', {timeout:10000},async()=>withSource(async(source,f)=>{
  for(const value of [(()=>{const b=bytes('A');b[b.length-1]^=1;return b;})(),bytes('A').subarray(1)]){f.controls.read=()=>Promise.resolve(value);const result=await observe(source.provider.load(f.refs.A,f.context().context));assert.equal(result.ok,false);hasCode(hasCode(result.cause,'WEB_PNG_READ_FAILED').cause,'PREPARED_OUTFIT_SOURCE_IDENTITY');}
  assert.equal(f.decodes.length,0);assert.deepEqual(source.snapshot(),idle);
  const foreign=createAssetRef(f.refs.A.type,'https://unselected.invalid/outfit-A.png');const result=await observe(source.provider.load(foreign,f.context().context));hasCode(result.cause,'PREPARED_OUTFIT_SOURCE_NOT_SELECTED');assert.equal(f.reads.length,2);
}));

// Refunding occupied work or adding active after the reader permits a fifth reentrant job.
test('PGS03 four original jobs are occupied before reader reentry', {timeout:10000},async()=>withSource(async(source,f)=>{
  const gates=Array.from({length:4},deferred),seen=[],nested=[],contexts=Array.from({length:5},()=>f.context()),jobs=[];let calls=0;
  f.controls.read=()=>{const n=calls++;seen.push([...source.sourceLedger.active]);if(n<3)nested.push(source.provider.load(f.refs.A,contexts[n+1].context));else nested.push(source.provider.load(f.refs.A,contexts[4].context));return gates[n].promise;};
  const first=source.provider.load(f.refs.A,contexts[0].context);jobs.push(first,...nested.slice().reverse());
  try{assert.equal(calls,4);assert.deepEqual(seen.map(set=>set.length),[1,2,3,4]);assert.ok(seen[0].includes(first));assert.ok(source.sourceLedger.active.has(first));
    const fifth=await observe(nested[0]);assert.equal(fifth.ok,false);hasCode(fifth.cause,'PREPARED_OUTFIT_SOURCE_LIMIT');
    const busy=await observe(source.provider.load(f.refs.B,contexts[0].context));hasCode(busy.cause,'PREPARED_OUTFIT_SOURCE_CONTEXT_BUSY');
    assert.deepEqual(source.snapshot(),{...idle,activeJobs:4,pendingReads:4,encodedReservedBytes:332});
  }finally{for(const gate of gates)gate.resolve(bytes('A'));}
  const results=await Promise.allSettled(jobs);for(const result of results)if(result.status==='fulfilled')f.values.push(result.value);
  assert.equal(source.sourceLedger.active.size,0);assert.equal(source.snapshot().decodedLiveBytes,4096);
}));

// Caller cancellation cannot make an unfulfilled reader physically disappear.
test('PGS04 cancelled original reader keeps reservation through actual settlement', {timeout:10000},async()=>withSource(async(source,f)=>{
  const gate=deferred(),c=f.context();f.controls.read=()=>gate.promise;const original=source.provider.load(f.refs.A,c.context),result=observe(original);
  try{c.controller.abort('reader cancellation');await nextTurn();assert.equal(source.sourceLedger.active.has(original),true);assert.deepEqual(source.snapshot(),{...idle,activeJobs:1,pendingReads:1,encodedReservedBytes:83});}
  finally{gate.resolve(bytes('A'));}const rejected=await result;assert.equal(rejected.ok,false);hasCode(rejected.cause,'WEB_PNG_CANCELLED');assert.equal(f.decodes.length,0);assert.deepEqual(source.snapshot(),idle);
}));

// Dropping raw ownership or treating PNG cancellation as decode completion undercounts work.
test('PGS05 pending original decode keeps raw bytes until late bitmap retires', {timeout:10000},async()=>withSource(async(source,f)=>{
  const gate=deferred(),entered=deferred(),c=f.context();f.controls.decode=()=>{entered.resolve();return gate.promise;};const original=source.provider.load(f.refs.A,c.context),result=observe(original);let late;
  try{await entered.promise;c.controller.abort('decode cancellation');await nextTurn();assert.equal(source.sourceLedger.active.has(original),true);assert.deepEqual(source.snapshot(),{...idle,activeJobs:1,encodedReservedBytes:83,rawOwnedBytes:83});}
  finally{late=f.makeBitmap();gate.resolve(late);}const rejected=await result;assert.equal(rejected.ok,false);hasCode(rejected.cause,'WEB_PNG_CANCELLED');assert.equal(late.closed,1);assert.equal(f.canvases.length,0);assert.deepEqual(source.snapshot(),idle);
}));

// Replacing undefined failure or freeing work before rejected reader settlement loses evidence.
test('PGS06 original undefined reader rejection survives close', {timeout:10000},async()=>withSource(async(source,f)=>{
  const gate=deferred();f.controls.read=()=>gate.promise;const original=source.provider.load(f.refs.A,f.context().context),result=observe(original);let closing,settled=false;
  try{closing=source.close();void closing.then(()=>{settled=true;},()=>{settled=true;});assert.equal(source.close(),closing);await nextTurn();assert.equal(settled,false);assert.equal(source.sourceLedger.active.has(original),true);
    const refused=await observe(source.provider.load(f.refs.A,f.context().context));hasCode(refused.cause,'PREPARED_OUTFIT_SOURCE_CLOSED');}
  finally{gate.reject(undefined);}const rejected=await result;hasCode(rejected.cause,'WEB_PNG_READ_FAILED');assert.equal(rejected.cause.cause,undefined);await closing;assert.deepEqual(source.snapshot(),{...idle,state:'closed'});
}));

// Hiding native quarantine would incorrectly claim successful source close.
test('PGS07 genuine PNG retirement failure remains observable at close', {timeout:10000},async()=>{
  const create=await factory(),f=fixture(),failure=new Error('controlled bitmap retirement');f.controls.closeThrow=true;f.controls.closeCause=failure;const source=create(f.options);
  try{
  const result=await observe(source.provider.load(f.refs.A,f.context().context));assert.equal(result.ok,false);assert.ok(result.cause.cleanupErrors.includes(failure));assert.equal(f.bitmaps[0].closed,1);assert.equal(source.snapshot().activeJobs,0);
  const closing=source.close();assert.equal(source.close(),closing);const closed=await observe(closing);assert.equal(closed.ok,false);hasCode(closed.cause,'WEB_PNG_CLOSE_INCOMPLETE');assert.ok(closed.cause.cleanupErrors.includes(failure));
  }finally{await observe(source.close());}
});

// Early close completion or stealing already-issued values breaks manager ownership.
test('PGS08 close waits late decode and preserves already issued manager values', {timeout:10000},async()=>withSource(async(source,f)=>{
  const issued=await load(source,f,'B'),gate=deferred(),entered=deferred();f.controls.decode=()=>{entered.resolve();return gate.promise;};const pending=observe(source.provider.load(f.refs.A,f.context().context));let closing,settled=false,late;
  try{await entered.promise;closing=source.close();void closing.then(()=>{settled=true;},()=>{settled=true;});await nextTurn();assert.equal(settled,false);assert.equal(source.snapshot().liveValues,1);assert.ok(isTexture(issued));}
  finally{late=f.makeBitmap();gate.resolve(late);}const result=await pending;assert.equal(result.ok,false);hasCode(result.cause,'WEB_PNG_PROVIDER_CLOSED');await closing;assert.equal(late.closed,1);assert.equal(source.snapshot().decodedLiveBytes,1024);
  source.provider.dispose(issued);assert.equal(source.snapshot().decodedLiveBytes,0);assert.throws(()=>source.provider.dispose({}),cause=>cause.code==='PREPARED_OUTFIT_SOURCE_VALUE_INVALID');
}));
