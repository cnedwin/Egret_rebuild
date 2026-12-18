// SPDX-License-Identifier: Apache-2.0
// Binary twins of the draw-order inputs the JSON admission refuses, and lists that would cost far more storage than their
// bytes. The parent runs this file with a small heap and a deadline: an unguarded reader that loops or fills the heap
// fails the parent rather than holding it.
import assert from 'node:assert/strict';
import {createEngine} from '@egret/engine';import {createSpineContentLoader} from '@egret/spine';
import {host} from '../../../tests/helpers/engine.mjs';import {fixture,ports,source,codes} from './fixtures.mjs';
const order=offsets=>({drawOrder:[{time:0,offsets}]}),offset=(slot,delta=0)=>({slot,offset:delta});
// The six inputs of draw-order-child.mjs: three of them never end in an unguarded binary reader.
const twins=[order([offset('second'),offset('first')]),order([offset('first'),offset('first')]),order([offset('first',1),offset('second')]),order([offset('first',2)]),{drawOrderFolder:[{slots:['first','second'],keys:[{time:0,offsets:[offset('second'),offset('first')]}]}]},{drawOrderFolder:[{slots:['second','first'],keys:[]}]}];
// 2048 slots: a key that moves one slot, or a folder without slots, makes lists of every slot from a few bytes.
const wide=animation=>{const value=source();for(let i=2;i<2048;i++)value.slots.push({name:'s'+i,bone:'root'});value.animations.idle=animation;return value;};
const keys=Array.from({length:30000},(_,i)=>({time:i/1000,offsets:[offset('first',1)]})),folders=Array.from({length:30000},()=>({slots:[],keys:[]}));
const cases=[...twins.map(animation=>{const value=source();value.animations.idle=animation;return [value,'SPINE_JSON_DRAW_ORDER_FAILED'];}),[wide({drawOrder:keys}),'SPINE_JSON_LIMIT_FAILED'],[wide({drawOrderFolder:folders}),'SPINE_JSON_LIMIT_FAILED']];
for(const [value,json] of cases){
 const engine=await createEngine({host:host().adapter}),data=fixture({skeleton:value,includeBinary:true}),p=ports(data),loader=createSpineContentLoader(engine,engine.createScope(),data.manifest,p.factory);
 try{
  for(const [id,code] of [['e_json',json],['e_binary','SPINE_BINARY_LIMIT_FAILED']]){
   const group=loader.load(engine.createScope(),[id]);
   await assert.rejects(group.ready,e=>codes(e).includes(code));
  }
 }finally{await loader.close();await engine.dispose();}
}
console.log(JSON.stringify({status:'PASS',refused:cases.length*2}));
