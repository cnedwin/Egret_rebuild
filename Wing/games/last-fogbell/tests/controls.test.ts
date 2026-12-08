import test from 'node:test';
import assert from 'node:assert/strict';
import { insideControl,northOfferArea,worldMouse,readControls,type AimMemory } from '../src/sim/controls.ts';
import {guideTarget,markNorthSalvage,packSailing} from '../src/sim/ferries.ts';
import { step } from '../src/rules.ts';
import { game } from './fixtures.ts';
const zero={x:0,y:0},east={x:1,y:0},north={x:0,y:-1};
const idle={movement:zero,look:zero,trigger:false,mouseChanged:false};
test('城图与交互键之间的街面可点射，两侧按钮各自接收按压',()=>{
  const map={x:651,y:454,width:86,height:62},action={x:819,y:454,width:208,height:62};
  const s=game();s.guards=[];s.autoFire=false;
  const mouse=worldMouse(p=>[map,action].some(b=>insideControl(p,b)));
  for(const button of [map,action]){
    mouse.down(button);mouse.move({x:704,y:454});
    const press=mouse.read();assert.equal(press.held,false);assert.equal(press.tap,false);
    mouse.up();
  }
  const gap={x:704,y:454};
  mouse.down(gap);mouse.up();
  const press=mouse.read();assert.deepEqual(press.point,gap);
  step(s,readControls({source:'walk',angle:0},{...idle,mouseAngle:.91,mouseChanged:press.changed,trigger:press.tap}));
  assert.equal(s.shots,1);assert.equal(s.magazineRounds,7);assert.ok(Math.abs(s.player.angle-.91)<1e-6);
});
test('点击北岸按钮并移出后才松开，只改路标，弹匣与守卫警戒不变',()=>{
  const s=game();s.tutorialStep=3;s.guidedExitId='q2';
  const g=s.guards[0];s.guards=[g];Object.assign(g,{x:12,z:6,angle:Math.PI/2});
  const mag=s.magazineRounds,mode=g.mode,alert=s.guardAlert,aim:AimMemory={source:'walk',angle:0};
  const mouse=worldMouse(p=>!s.trackSalvage&&insideControl(p,northOfferArea(false)));
  mouse.down({x:151,y:160});assert.ok(markNorthSalvage(s));
  for(const p of [{x:151,y:160},{x:390,y:220}]){
    mouse.move(p);const m=mouse.read();
    step(s,readControls(aim,{...idle,mouseAngle:m.point?Math.PI/2:undefined,mouseChanged:m.changed,trigger:m.held||m.tap}));
    assert.equal(s.shots,0);assert.equal(s.magazineRounds,mag);assert.equal(g.mode,mode);assert.equal(s.guardAlert,alert);
  }
  mouse.up();assert.equal(guideTarget(s).drawer?.id,'north-drawer');
  assert.equal(packSailing(s).tracked?.id,'q2');
  mouse.down({x:390,y:220});assert.ok(mouse.read().tap);
});
test('键鼠、手柄和双拇指都能向东走并向北击发',()=>{
  for(const input of [
    {...idle,movement:east,mouseChanged:true,mouseAngle:Math.PI},
    {...idle,movement:east,look:north},
    {...idle,leftThumb:east,rightThumb:north}
  ]){
    const s=game();s.guards=[];const aim:AimMemory={source:'walk',angle:0};
    step(s,readControls(aim,{...input,trigger:true}));
    assert.ok(s.player.x>0);assert.equal(s.player.z,6);assert.equal(s.magazineRounds,7);
    assert.ok(Math.cos(s.player.angle)<-.999);
  }
});
test('静止鼠标随地面重投射，松开右杆保持朝向直到鼠标再次活动',()=>{
  const aim:AimMemory={source:'walk',angle:0};
  readControls(aim,{...idle,mouseAngle:.2,mouseChanged:true});
  readControls(aim,{...idle,mouseAngle:.3});assert.equal(aim.angle,.3);
  readControls(aim,{...idle,look:east,mouseAngle:.4});assert.equal(aim.angle,Math.PI/2);
  readControls(aim,{...idle,mouseAngle:.5});assert.equal(aim.angle,Math.PI/2);
  readControls(aim,{...idle,mouseAngle:.6,mouseChanged:true});assert.equal(aim.angle,.6);
});

test('两指持续移动、转向和击发，收回右杆停止开火且左杆独立',()=>{
  const s=game();s.guards=[];s.autoFire=false;
  const aim:AimMemory={source:'walk',angle:0};
  const tick=(right?:{x:number;y:number})=>step(s,readControls(aim,{...idle,manualFire:true,leftThumb:east,rightThumb:right}));
  for(let i=0;i<30;i++)tick(i<15?north:east);
  assert.ok(s.shots>=2);assert.ok(s.player.x>3);assert.ok(Math.abs(s.player.angle-Math.PI/2)<.001);
  const shots=s.shots,x=s.player.x;
  for(let i=0;i<24;i++)tick(i<12?{x:0,y:-.5}:undefined);
  assert.equal(s.shots,shots);assert.ok(s.player.x>x);assert.ok(Math.cos(s.player.angle)<-.999);
});
