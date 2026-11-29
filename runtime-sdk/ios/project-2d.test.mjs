// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine, Sprite} from '@egret/engine';
import {createPortableScene} from '../project/portable-scene.mjs';

async function openEffect(host) {
  const engine=await createEngine({host}), scope=engine.createScope();
  const sprite=engine.stage.addChild(scope.use(new Sprite()));
  sprite.graphics.beginFill(0xff4010).drawRect(4,4,18,16).endFill();
  sprite.renderEffect={blurRadius:2};
  return {
    width:32,height:32,pages:[],
    capture:()=>engine.captureSharedFrame({width:32,height:32,clearColor:0,clearAlpha:1,outputAlpha:'opaque'}),
    async close(){try{scope.dispose();}finally{await engine.dispose();}}
  };
}

test('the advanced native receiver accepts a real EGR6 capture while the baseline receiver preserves its capability boundary',async()=>{
  const ios=createPortableScene({},openEffect,'iOS',{advanced2D:true});
  const baseline=createPortableScene({},openEffect,'baseline');
  try {
    await ios.start(); await baseline.start();
    assert.equal(Buffer.from(ios.frame(0)).subarray(0,4).toString(),'EGR6');
    assert.throws(()=>baseline.frame(0),/normal EGR2/);
  } finally {await Promise.all([ios.close(),baseline.close()]);}
});

test('an iOS 2D slot retains its published page across a refused replacement and retries the same capture',async()=>{
  const page=(source,value)=>({source,slot:1,width:1,height:1,pixels:()=>Uint8Array.of(value,0,0,255)});
  const previous=page({},1),next=page({},2);
  let current=[previous], epoch=0, refused=true, captures=0;
  const signals=[];
  const scene=createPortableScene({
    upload(slot,width,height,data){
      const value=new Uint8Array(data)[0];signals.push(['upload',value]);
      if(value===2&&refused)return false;
      epoch=value;return true;
    },
    release(slot){signals.push(['release',slot]);epoch=0;return true;}
  },async host=>{
    const game=await openEffect(host);
    return {...game,currentPages:()=>current,capture:index=>{captures++;return game.capture(index);}};
  },'iOS',{advanced2D:true});
  try {
    await scene.start();
    assert.equal(scene.publish(),true);
    current=[next];
    assert.throws(()=>scene.frame(2),/atlas publication refused/);
    assert.equal(epoch,1);
    refused=false;
    assert.equal(Buffer.from(scene.frame(2)).subarray(0,4).toString(),'EGR6');
    assert.equal(epoch,2);assert.equal(captures,1);
    assert.deepEqual(signals,[['upload',1],['upload',2],['upload',2]]);
  } finally {await scene.close();}
});
