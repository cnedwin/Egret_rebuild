// SPDX-License-Identifier: Apache-2.0
// Supplied public PNG ports prove controlled orchestration, never native decoding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isTexture } from '@egret/engine';
import { fixture, factory, idle } from '../helpers/prepared-outfit-source-fixture.mjs';

async function sourceBaseline(){
  const create=await factory(),f=fixture(),source=create(f.options);let value;
  try{value=await source.provider.load(f.refs.A,f.context().context);assert.ok(isTexture(value));assert.equal(source.assetEvidence.get(value).sha256,'376a6eaaeb1ca8861b6a0ee62db3edbb0ec926648f8c20cfd5f6e57c1bf44960');assert.equal(source.snapshot().decodedLiveBytes,1024);}
  finally{if(value)source.provider.dispose(value);await source.close();}
  return create;
}
async function refused(create,input){let accidental;try{assert.throws(()=>{accidental=create(input);},cause=>{assert.equal(cause.code,'PREPARED_OUTFIT_SOURCE_OPTIONS_INVALID');return true;});}finally{if(accidental)await accidental.close();}}

// Nonrecord input must fail at the source boundary rather than become browser work.
for(const [name,input] of [['null',null],['array',[]],['number',0],['string','options'],['function',()=>{}]]){
  test('PGSX01 source refuses '+name+' options before browser work',{timeout:10000},async()=>{const create=await sourceBaseline();await refused(create,input);});
}
// Only undefined chooses the default; an explicitly invalid reader never does.
for(const [name,reader] of [['null',null],['number',1],['object',{}]]){
  test('PGSX02 source refuses explicit '+name+' reader',{timeout:10000},async()=>{const create=await sourceBaseline(),f=fixture();await refused(create,{readBytes:reader,ports:f.ports});});
}
test('PGSX03 omitted and explicit undefined reader can construct the default with supplied PNG ports',{timeout:10000},async()=>{
  const create=await sourceBaseline();for(const explicit of [false,true]){const f=fixture(),options={ports:f.ports};if(explicit)options.readBytes=undefined;const source=create(options);try{assert.deepEqual(source.snapshot(),idle);}finally{await source.close();}}
});
