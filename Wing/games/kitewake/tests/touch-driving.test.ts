import test from 'node:test';
import assert from 'node:assert/strict';
import {DrivingSource} from '../src/touch-driving.ts';

test('手机配对闲置手柄仍自动起步，刹车松开后再加速',()=>{
  const source=new DrivingSource();
  source.samplePad(true,false,false);
  assert.equal(source.touchLayout(true),true);
  assert.equal(source.throttle(true,true,0,0),1);
  source.touchDown();
  assert.equal(source.throttle(true,true,0,1),0);
  source.samplePad(true,false,false);
  assert.equal(source.throttle(true,true,0,0),1);
  assert.equal(source.throttle(true,false,0,0),0);
});

test('实际操作手柄接管油门；再触屏时仍按屏上模式驾驶',()=>{
  const source=new DrivingSource();
  source.samplePad(true,true,false);
  assert.equal(source.touchLayout(true),false);
  assert.equal(source.throttle(true,true,.4,0),.4);
  source.touchDown();
  source.samplePad(true,true,true);
  assert.equal(source.touchLayout(true),true);
  assert.equal(source.throttle(true,true,0,0),1);
  source.samplePad(false,false,false);
  assert.equal(source.touchLayout(false),false);
});
