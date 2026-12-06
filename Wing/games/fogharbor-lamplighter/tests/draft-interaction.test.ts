import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { configureInput, beginStick, endStick, joystick, movement, moveStick, resetStick, suspendStick } from '../src/input.ts';
import { pendingDraftSave, retryDraftSave, takeDraftCard } from '../src/session.ts';
import { launch } from './fixtures.ts';
import { chooseCard, step } from '../src/rules.ts';

test('the same movement finger can move or lift while another finger selects a card',()=>{
  const idleKeys={keys:{axis:()=>({x:0,y:0}),down:()=>false}} as never;
  launch();configureInput(data.input.stickRadius,data.input.stickDeadZone);
  resetStick();beginStick(10,100,200,960);moveStick(10,160,200);
  suspendStick(true);beginStick(20,700,200,960);moveStick(20,620,200);
  moveStick(10,74,200);endStick(20);
  assert.deepEqual(movement(idleKeys),{x:0,y:0});
  suspendStick(false);
  assert.ok(movement(idleKeys).x<0);
  assert.equal(joystick().dx,-26);assert.equal(joystick().active,true);
  suspendStick(true);endStick(10);suspendStick(false);
  assert.equal(joystick().active,false);assert.equal(joystick().dx,0);
});

test('failed or throwing storage retains one upgrade, locks the next offer and confirms only after a durable retry',()=>{
  const r=launch();r.phase='draft';r.pendingDrafts=2;r.cards=['wire','braid','boot'];
  let writes=0,announced=0,rankOnDisk=1;
  const w={progress:{save:(_slot:string,s:{run:{owned:{wire:number}}})=>{
    writes++;if(writes===1)return false;if(writes===2)throw Error('unavailable');
    rankOnDisk=s.run.owned.wire;return true;
  }},commercial:{track(){announced++;}},emitEvent(){},text:(k:string)=>k} as never;
  assert.equal(takeDraftCard(w,0),false);
  assert.equal(pendingDraftSave(r),true);
  assert.equal(chooseCard(0),false);
  assert.equal(takeDraftCard(w,0),false);assert.equal(writes,1);
  assert.equal(retryDraftSave(w),false);
  assert.deepEqual([r.owned.wire,r.pendingDrafts,rankOnDisk,announced],[2,1,1,0]);
  assert.equal(retryDraftSave(w),true);assert.equal(retryDraftSave(w),false);
  assert.deepEqual([r.owned.wire,r.pendingDrafts,rankOnDisk,announced],[2,1,2,1]);
});

test('combat waits for the last chosen card to be saved before the next tick',()=>{
  const r=launch();r.phase='draft';r.pendingDrafts=1;r.cards=['wire'];
  let canWrite=false;
  const w={progress:{save:()=>canWrite},commercial:{track(){}},emitEvent(){},text:()=>''} as never;
  assert.equal(takeDraftCard(w,0),false);
  step(1,{x:1,y:0});assert.equal(r.time,0);
  canWrite=true;assert.equal(retryDraftSave(w),true);
  step(1/30,{x:1,y:0});assert.ok(r.time>0);
});
