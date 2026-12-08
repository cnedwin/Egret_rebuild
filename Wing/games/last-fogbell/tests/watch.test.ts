import test from 'node:test';
import assert from 'node:assert/strict';
import {game} from './fixtures.ts';
import {content} from '../src/data.ts';
import {timetable} from '../src/sim/ferries.ts';
import {hear} from '../src/sim/guards.ts';
import {step} from '../src/rules.ts';
import {free,distance} from '../src/sim/geometry.ts';

test('首区二十处柜骸、十一名分岗守卫和两环标线均可步行抵达',()=>{
  const s=game(),map=content.map;
  assert.equal(s.crates.length,20);
  assert.deepEqual(['ticker','cup','quill','mite'].map(k=>s.guards.filter(g=>g.kind===k).length),[4,2,1,4]);
  for(const p of [...s.crates,...timetable(map.id),...map.sideDoors,...s.guards.flatMap(g=>g.route)])assert.ok(free(p.x,p.z,.36),JSON.stringify(p));
  for(const loop of map.streets){
    assert.deepEqual(loop[0],loop.at(-1));
    for(let i=1;i<loop.length;i++){
      const a=loop[i-1],b=loop[i],n=Math.ceil(distance(a,b)*2);
      for(let k=0;k<=n;k++)assert.ok(free(a.x+(b.x-a.x)*k/n,a.z+(b.z-a.z)*k/n,.36),JSON.stringify([a,b]));
    }
  }
});
test('听盏犬隔墙听距 9 × 2.2 ÷ 2，查实际声源',()=>{
  const s=game(),dog=s.guards.find(g=>g.kind==='cup')!,warden=s.guards[0];
  s.guards=[dog,warden];
  Object.assign(dog,{x:-10,z:-3.5});Object.assign(warden,{x:-10,z:-3.5});
  hear(s,{x:-10,z:6.45},9);assert.equal(dog.mode,'patrol');
  hear(s,{x:-10,z:6.35},9);assert.equal(dog.mode,'investigate');assert.equal(warden.mode,'patrol');
  assert.deepEqual(dog.memory,{x:-10,z:6.35});
});
test('投签架亮线 0.9 秒，侧移离线能避开 15 点伤害',()=>{
  for(const dodge of [false,true]){
    const s=game(),g=s.guards.find(g=>g.kind==='quill')!;s.guards=[g];s.autoFire=false;
    Object.assign(g,{x:0,z:-5,angle:0,awareness:1});Object.assign(s.player,{x:0,z:6});
    assert.ok(step(s).some(e=>e.type==='tell'));
    if(dodge)s.player.x=2;
    const ev=step(s,{},.94);assert.ok(ev.some(e=>e.type==='enemyshot'));
    assert.equal(s.player.hp,dodge?100:85);
  }
});
test('每次末钟指向当班渡口，换班解除，下一班重新从原地集结',()=>{
  const s=game();s.autoFire=false;
  for(const exit of timetable(s.currentDistrictId)){
    s.elapsed=exit.end-10-.02;
    const ev=step(s);
    assert.equal(s.rallyExitId,exit.id);assert.ok(ev.some(e=>e.type==='bell'&&e.kind==='10'));
    assert.ok(s.guards.every(g=>g.mode==='rally'));
    const before=s.guards.map(g=>({...g}));
    step(s,{},.5);assert.ok(s.guards.every((g,i)=>distance(g,before[i])>0 && distance(g,before[i])<2));
    s.elapsed=exit.end-.02;step(s);assert.equal(s.rallyExitId,'');assert.ok(s.guards.every(g=>g.mode!=='rally'));
  }
});

test('灯照听盏犬会显示它的实体，秤棚拦住光线便失去标记',()=>{
  const s=game(),dog=s.guards.find(g=>g.kind==='cup')!;
  s.guards=[dog];s.autoFire=false;
  Object.assign(s.player,{x:-17,z:-5});Object.assign(dog,{x:-17,z:4});
  step(s,{aimZ:1});assert.equal(s.litThreatId,dog.id);
  Object.assign(s.player,{x:-16,z:1});Object.assign(dog,{x:-4,z:1});
  step(s,{aimX:1});assert.equal(s.litThreatId,'');
});
