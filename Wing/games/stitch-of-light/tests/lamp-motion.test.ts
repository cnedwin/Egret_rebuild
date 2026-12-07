import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import {bossOf,content} from '../src/data.ts';
import {lampMotion} from '../src/lamp-motion.ts';

test('鼓门半血灯摆两次换向，13 度风峰令影长增至 1.65、影斜达到 19 度',()=>{
  const def=bossOf('drum'),at=(t:number)=>lampMotion(t*def.flipTime,def,false);
  assert.deepEqual(at(-1),{angle:0,stretch:1,tilt:0});
  assert.deepEqual(at(.16),{angle:def.lamp.peak,stretch:def.lamp.stretch,tilt:def.lamp.tilt});
  assert.ok(at(.39).angle<0 && at(.59).angle>0 && at(.78).angle<0);
  assert.equal(at(1).angle,0);
  for(let i=1;i<60;i++)assert.ok(Math.abs(at(1+i*.04).angle)<=def.lamp.residual);
});

test('减弱摇晃时保留固定的长影',()=>{
  for (const def of content.bosses) {
    assert.deepEqual(lampMotion(0,def,true),lampMotion(def.flipTime*2,def,true));
    assert.equal(lampMotion(def.flipTime,def,true).stretch,def.lamp.stretch);
  }
});
