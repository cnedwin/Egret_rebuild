import test from 'node:test';
import assert from 'node:assert/strict';
import {feel} from '../src/sim/catalog.ts';
import {landingCue,cargoCue} from '../src/sim/presentation.ts';

test('只在成功登舱后起吊，减少动态效果直接交割',()=>{
  const half=feel('liftSeconds')/2;
  assert.equal(landingCue('playing',half,false).lift,0);
  assert.equal(landingCue('lost',half,false).speed,1);
  assert.deepEqual(landingCue('won',half,false),{lift:.5,speed:feel('liftSpeed'),finished:false});
  assert.equal(landingCue('won',2*half,false).finished,true);
  assert.deepEqual(landingCue('won',0,true),{lift:0,speed:1,finished:true});
});

test('第二件货等到落格间隔才出现，减少动态效果直接显示原格',()=>{
  const interval=feel('manifestInterval');
  assert.ok(cargoCue(1,interval/2,interval,false)<0);
  assert.equal(cargoCue(1,interval,interval,false),0);
  assert.equal(cargoCue(1,interval+.23,interval,false),1);
  assert.equal(cargoCue(6,0,interval,true),1);
});
