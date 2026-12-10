import test from 'node:test';
import assert from 'node:assert/strict';
import {chaseAimHeight,framePair,obscures,packClearance,underKart} from '../src/sightline.ts';

test('十米内六车并行时镜头完全抬升，单车靠近时来袭预警增加俯视幅度',()=>{
  const player={x:0,y:0,z:0};
  const rivals=[[-.32,-2.7],[2.7,-.25],[-2.6,2.2],[-1.2,5],[1.45,5.8]].map(([x,z])=>({x,y:0,z}));
  assert.equal(packClearance(player,rivals,false),1);
  assert.ok(packClearance(player,rivals.slice(0,1),true)>packClearance(player,rivals.slice(0,1),false));
  assert.equal(packClearance(player,[{x:0,y:4,z:0},{x:0,y:0,z:11}],true),0);
});

test('侧向净空探点随对手车身转动，已占用的路面不触发让视',()=>{
  const car={x:2,z:4,yaw:0};
  assert.equal(underKart(2,5.6,car),true);
  assert.equal(underKart(3.5,4,car),false);
  car.yaw=Math.PI/2;
  assert.equal(underKart(2,5.6,car),false);
  assert.equal(underKart(3.5,4,car),true);
});

test('树冠进入追车镜头至座舱的视线时让开，退出视线后可恢复',()=>{
  const eye={x:0,y:3,z:-7},driver={x:0,y:1.4,z:0};
  const crown={x:0,y:1,z:-4,radius:2,height:3};
  assert.ok(obscures(eye,driver,crown));
  assert.ok(obscures(eye,driver,{...crown,z:-7}));
  assert.equal(obscures(eye,driver,{...crown,x:8}),false);
  assert.equal(obscures(eye,driver,{...crown,y:6}),false);
  assert.equal(obscures(eye,driver,{...crown,z:5}),false);
});
test('飞跃取景平分近处鸢翼和远处栈头的视角',()=>{
  const eye={x:0,y:0,z:0},kite={x:3,y:2,z:8},deck={x:-8,y:-4,z:28};
  const aim=framePair(eye,kite,deck);
  const cos=(p:typeof kite)=>(aim.x*p.x+aim.y*p.y+aim.z*p.z)/(Math.hypot(aim.x,aim.y,aim.z)*Math.hypot(p.x,p.y,p.z));
  assert.ok(Math.abs(cos(kite)-cos(deck))<1e-8);
  assert.ok(cos(kite)>Math.cos(30*Math.PI/180));
});

test('拥挤起跑时车尾留在屏幕内，宽视角下不改变原取景',()=>{
  const eye=7.7, rearRange=6, aimRange=10, target=1.02;
  const y=chaseAimHeight(eye, 0, rearRange, aimRange, target, 42);
  const pitch=Math.atan2(y-eye,aimRange);
  const rear=(1+Math.tan(pitch-Math.atan2(-eye,rearRange))/Math.tan(21*Math.PI/180))/2;
  assert.ok(rear<=.85 && rear>.82);
  assert.equal(chaseAimHeight(eye,0,rearRange,aimRange,target,75),target);
  assert.equal(chaseAimHeight(eye,0,rearRange,aimRange,y,42),y);
});
