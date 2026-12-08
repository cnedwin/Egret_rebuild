import test from 'node:test';
import assert from 'node:assert/strict';
import {lessonFor} from '../src/lessons.ts';
test('风匣和漂移机会优先于未完成的刹车教学，成功的动作不再提示',()=>{
  const done={throttle:true,steer:true,drift:false,item:false,brake:false};
  const bend={finished:false,held:false,speed:18,bend:.05,drifting:false,grounded:true,minDrift:10};
  assert.equal(lessonFor(done,{...bend,held:true}),'item');
  assert.equal(lessonFor(done,bend),'drift');
  assert.equal(lessonFor({...done,drift:true},bend),'brake');
  assert.equal(lessonFor(done,{...bend,bend:0}),undefined);
  assert.equal(lessonFor(done,{...bend,finished:true,held:true}),undefined);
});
