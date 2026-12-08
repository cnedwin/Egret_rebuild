import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from './fixtures.ts';
import { step } from '../src/rules.ts';
test('锥内首个眼灯可辨，移开光束即清空', () => {
  const s = game();
  s.guards = s.guards.slice(0, 1);
  Object.assign(s.guards[0], { x: 0, z: 0 });
  step(s, { aimX: 0, aimZ: -1 });
  assert.equal(s.litThreatId, s.guards[0].id);
  step(s, { aimX: 0, aimZ: 1 });
  assert.equal(s.litThreatId, '');
});

test('灯光全角 36 度，有效距离 18 米，锥内多个守卫取最接近灯轴者', () => {
  const s=game();s.autoFire=false;s.guards=s.guards.slice(0,2);
  Object.assign(s.guards[0],{x:2.9,z:-4});Object.assign(s.guards[1],{x:.4,z:-5});
  step(s,{aimZ:-1});assert.equal(s.litThreatId,s.guards[1].id);
  Object.assign(s.guards[1],{x:0,z:-12.1});Object.assign(s.guards[0],{x:3.4,z:-4});
  step(s,{aimZ:-1});assert.equal(s.litThreatId,'');
});
import {fogSight} from '../src/sim/fogSight.ts';
import {localClearance,mistCurl,mistRefill} from '../src/sim/mist.ts';
test('灯扫过同一块铺板后，0.4 秒回填一半，0.8 秒合拢',()=>{
  const exposed=localClearance(1,0,0);
  assert.equal(exposed,1);
  const halfway=localClearance(0,exposed,.4);
  assert.equal(halfway,.5);assert.equal(localClearance(0,halfway,.4),0);
  assert.equal(localClearance(.8,halfway,.1),.8);
});
test('扫灯将两侧雾丝推开再卷回，零点八秒回填，远眼灯的末钟可视距离是二十五米',()=>{
  const a=mistCurl(.3,-1,3),b=mistCurl(.3,1,3);
  assert.ok(a.cross<0 && b.cross>0 && a.alpha>0);
  assert.ok(b.cross>mistCurl(.3,1,0).cross);
  assert.ok(mistCurl(.7,1,3).cross<0);
  assert.ok(mistCurl(mistRefill(),1,3).alpha<.00001);
  assert.equal(fogSight(23,true,false,18,false).eyes,false);
  assert.equal(fogSight(25,true,false,18,true).eyes,true);
  assert.equal(fogSight(23,false,true,18,true).eyes,false);
});
test('八米外未照到的守卫仅露眼灯；照亮、贴近与隔墙三种状态分明',()=>{
  assert.deepEqual(fogSight(8,true,false,15,false),{eyes:true,body:0});
  assert.deepEqual(fogSight(8,true,true,15,false),{eyes:true,body:1});
  assert.equal(fogSight(4,true,false,15,false).body,.6);
  assert.deepEqual(fogSight(8,false,true,15,true),{eyes:false,body:0});
});
