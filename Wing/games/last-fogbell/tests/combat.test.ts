import test from 'node:test';
import assert from 'node:assert/strict';
import { game, advance } from './fixtures.ts';
import { step } from '../src/rules.ts';
import {guardStep} from '../src/sim/guards.ts';
import {strikeReaches} from '../src/sim/strikes.ts';
import {firingPoint,shotRay} from '../src/sim/geometry.ts';

test('右杆手动击发沿射线命中近岗，灯锥可以同时辨认偏轴更小的远岗',()=>{
  const s=game();s.autoFire=false;s.guards=s.guards.slice(0,2);
  const [near,far]=s.guards;
  Object.assign(s.player,{x:0,z:6,angle:Math.PI});
  Object.assign(near,{x:.42,z:2,pauseUntil:20});Object.assign(far,{x:.80,z:-8,pauseUntil:20});
  const ray=shotRay(s),hp=far.hp;
  assert.equal(ray.victim?.id,near.id);
  const [x,,z]=firingPoint(s);
  assert.ok(Math.abs(x)<.00001 && Math.abs(z-(6-ray.reach))<.00001);
  const events=step(s,{aimX:0,aimZ:-1,fire:true});
  assert.equal(s.litThreatId,far.id);assert.equal(far.hp,hp);
  const shot=events.find(e=>e.type==='shot')!,hit=events.find(e=>e.type==='hit')!;
  assert.equal(hit.id,near.id);assert.equal(shot.reach,ray.reach);
  assert.ok(Math.abs(hit.x)<.00001 && Math.abs(hit.z-(6-ray.reach))<.00001);
});

test('背包中的集结射击预警与落点一致，侧移、超程和墙后均安全',()=>{
  for(const [x,z,px,pz,hit] of [
    [0,-1,0,6,true],[0,-1,2,6,false],[0,-16,0,6,false],[-10,-5,-10,8,false]
  ] as const){
    const s=game(),guard=s.guards.find(g=>g.kind==='quill')!;
    s.guards=[guard];s.rallyExitId='q1';s.elapsed=487;
    Object.assign(guard,{x,z,mode:'rally',angle:0,aimAngle:0,windup:.02,cooldown:1});
    Object.assign(s.player,{x:px,z:pz});
    assert.equal(strikeReaches(guard,s.player),hit);
    const hp=s.player.hp;
    guardStep(s,1/30,[]);
    assert.equal(s.player.hp<hp,hit);
  }
});
test('拨针器击中首个守卫，真实装填从余弹取一发', () => {
  const s = game();
  s.autoFire = false;
  s.guards = s.guards.slice(0, 1);
  Object.assign(s.guards[0], { x: 0, z: 0 });
  step(s, { fire: true, aimZ: -1 });
  assert.equal(s.magazineRounds, 7);
  assert.equal(s.guards[0].hp, 30);
  step(s, { reload: true });
  advance(s, 1.5);
  assert.equal(s.magazineRounds, 8);
  assert.equal(s.reserveRounds, 23);
});

test('移动装填可被翻滚打断，备弹只在锁针时扣除', () => {
  const s=game();s.guards=[];s.magazineRounds=3;
  step(s,{reload:true});
  step(s,{moveX:1},.5);
  assert.ok(s.player.x>1.2 && s.reloadLeft>0);
  step(s,{roll:true});
  assert.equal(s.reloadLeft,0);assert.equal(s.magazineRounds,3);assert.equal(s.reserveRounds,24);
  advance(s,.5);
  step(s,{reload:true});step(s,{fire:true},1.4);
  assert.equal(s.magazineRounds,8);assert.equal(s.reserveRounds,19);assert.equal(s.shots,0);
});
test('手动弹丸止于首面墙，自动模式也不向被遮守卫发射', () => {
  const s=game();s.guards=s.guards.slice(0,1);
  Object.assign(s.player,{x:-3,z:2});Object.assign(s.guards[0],{x:-15,z:2});
  const aim={aimX:-1,aimZ:0};step(s,aim);
  assert.equal(s.shots,0);assert.equal(s.litThreatId,'');
  const wall=step(s,{...aim,fire:true}).find(e=>e.type==='wall');
  assert.ok(wall);assert.ok(Math.abs(wall.x+6.5)<.001);
  assert.equal(s.guards[0].hp,52);assert.equal(s.magazineRounds,7);
});

test('十二米外偏五度只亮眼灯，弹道压到守卫才自动扣一发',()=>{
  const s=game();s.guards=s.guards.slice(0,1);
  const g=s.guards[0],angle=Math.PI/36;
  Object.assign(g,{x:0,z:-6});
  step(s,{aimX:Math.sin(angle),aimZ:-Math.cos(angle)});
  assert.equal(s.litThreatId,g.id);assert.equal(s.magazineRounds,8);
  step(s,{aimX:g.x-s.player.x,aimZ:g.z-s.player.z});
  assert.equal(s.magazineRounds,7);assert.equal(s.hits,1);assert.equal(g.hp,30);
});
