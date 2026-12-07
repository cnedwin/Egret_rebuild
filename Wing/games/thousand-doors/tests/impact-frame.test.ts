import test from 'node:test';
import assert from 'node:assert/strict';
import {contactInk,impactFrame,inkLimits} from '../src/impact-frame.ts';

test('同一画面的密集花瓣逐兽合记伤害，隔帧重新起算',()=>{
  const frame=impactFrame();
  for(let i=0;i<300;i++) frame.add({id:'boss',x:i,y:100,damage:4,killed:i===299,salvo:false});
  frame.add({id:'imp',x:42,y:84,damage:3,killed:true,salvo:true});
  assert.deepEqual(frame.take(),[
    {id:'boss',x:299,y:100,damage:1200,killed:true,salvo:false},
    {id:'imp',x:42,y:84,damage:3,killed:true,salvo:true}
  ]);
  assert.deepEqual(frame.take(),[]);
  assert.equal(inkLimits.sparks.reduce((sum,n)=>sum+n,0)+inkLimits.paper,102);
});

test('响廊每四响换一档火星，第三十二响亮心达到十像素',()=>{
  let previous=0;
  for(let n=1;n<=32;n++) {
    const stamp=contactInk(n,32);
    assert.equal(stamp.tier,Math.floor((n-1)/4));
    assert.ok(stamp.diameter>previous);
    assert.ok(stamp.count<=inkLimits.sparks[stamp.tier]);
    previous=stamp.diameter;
  }
  assert.deepEqual(contactInk(1,32),{tier:0,count:3,diameter:3});
  assert.deepEqual(contactInk(32,32),{tier:7,count:14,diameter:10});
  assert.deepEqual(contactInk(33,32),contactInk(32,32));
  assert.equal(inkLimits.rosettes,4);
  assert.equal(inkLimits.weaponMarks,3);
  assert.equal(inkLimits.damageLabels,8);
});
