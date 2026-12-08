import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { advanceBoss, damageBoss, enterArena } from '../src/boss.ts';
import { bossMoveOf, gridQuery } from '../src/data.ts';
import { currentLevel, emptyState, restore, snapshot, startRun } from '../src/state.ts';
import { step, type FrameEvent } from '../src/rules.ts';

function rehearsal(){
  const s=startRun('anvil',fresh('anvil'),'hall'),level=currentLevel(s);
  const a=level.arena!,events:FrameEvent[]=[];
  Object.assign(s.player,{x:a.spawn.x-120,y:a.spawn.y});
  enterArena(s,level,events);
  const b=s.boss!,tile=gridQuery(level);
  const contacts:{frame:number;damage:number;id:string}[]=[];
  function tick(){
    s.ticks++;s.elapsed=s.ticks/60;
    advanceBoss(s,level,tile,events,(_,damage,__,___,id)=>contacts.push({frame:s.ticks,damage,id}));
  }
  function until(condition:()=>boolean){
    for(let i=0;!condition() && i<400;i++)tick();
    assert.ok(condition(),'Choreography reached its cue');
  }
  return {s,b,level,a,events,contacts,tick,until};
}

test('垂绸锁定64宽的落点39帧，拧布前扫104伤14，撤到身后可逃',()=>{
  const {s,b,contacts,until}=rehearsal();
  assert.equal(b.hp,270);
  const locked=b.marks![0],half=13;
  assert.equal(bossMoveOf(b.moveId).reach*2,64);
  s.player.x=locked+32+half+3;
  until(()=>b.intent==='active');
  assert.equal(s.ticks,39);
  assert.equal(b.marks![0],locked);
  assert.equal(contacts.length,0);
  s.player.x=locked;
  until(()=>contacts.length===1);
  assert.equal(contacts[0].damage,16);
  until(()=>b.moveId==='dyer-twist');
  s.player.x=b.x-b.facing*50;
  until(()=>b.intent==='active');
  assert.equal(contacts.length,1);
  s.player.x=b.x+b.facing*104;
  until(()=>contacts.length===2);
  assert.equal(contacts[1].damage,14);
});

test('折染婆半血135翻面57帧，错版两个72宽落点相隔0.34秒，签线解开后才可落幕',()=>{
  const {s,b,a,level,contacts,events,until}=rehearsal();
  assert.equal(damageBoss(s,999,0,events),135);
  assert.equal(damageBoss(s,999,0,events),0);
  assert.equal(b.hp,135);
  assert.deepEqual(s.foes.filter(f=>f.id.startsWith('dyer/peg-')).map(f=>f.id),['dyer/peg-1','dyer/peg-2']);
  until(()=>b.moveId==='dyer-register');
  assert.equal(s.ticks,57);
  const [first,second]=b.marks!;
  assert.ok(Math.abs(first-second)>=72);
  assert.equal(bossMoveOf(b.moveId).reach*2,72);
  s.player.x=first;
  until(()=>contacts.length===1);
  assert.equal(contacts[0].frame,57+Math.ceil(.52*60));
  s.player.x=second;
  until(()=>contacts.length===2);
  assert.equal(contacts[1].frame-contacts[0].frame,Math.ceil(.34*60));
  assert.deepEqual(contacts.map(c=>c.damage),[14,14]);
  assert.deepEqual(events.filter(e=>e.type==='bossStrike').map(e=>e.x),[first,second]);
  const resumed=emptyState();
  assert.ok(restore(snapshot(s),resumed));
  assert.deepEqual(resumed.boss?.marks,b.marks);
  Object.assign(s.player,level.goal);
  step(s,{move:0});
  assert.equal(s.outcome,'playing');
  damageBoss(s,999,0,events);
  Object.assign(s.player,level.goal);step(s,{move:0});
  assert.equal(s.outcome,'won');
  assert.equal(a.bossId,'dyer');
});

test('折回染低飞两程，各走208、速度215、各伤13；折回中途重载只结算剩余路程',()=>{
  const {s,b,contacts,events,until}=rehearsal();
  damageBoss(s,135,0,events);
  until(()=>b.moveId==='dyer-return');
  const origin=b.x,face=b.facing;
  s.player.x=origin+face*100;
  until(()=>s.windShots.length===1);
  const launch=s.ticks;
  until(()=>s.windShots[0]?.leg==='back');
  assert.equal(s.ticks-launch+1,Math.ceil(208/215*60));
  assert.ok(Math.abs(s.windShots[0].x-origin-face*208)<1e-6);
  assert.equal(s.windShots[0].remaining,208);
  const resumed=emptyState();
  assert.ok(restore(snapshot(s),resumed));
  assert.deepEqual(resumed.windShots,s.windShots);
  until(()=>!s.windShots.length);
  assert.deepEqual(contacts.filter(c=>c.id==='dyer-return').map(c=>c.damage),[13,13]);
  const stateCopy=emptyState();
  assert.ok(restore(snapshot(resumed),stateCopy));
  for(let i=0;i<60;i++)assert.deepEqual(step(resumed,{move:0}),step(stateCopy,{move:0}));
  assert.deepEqual(resumed,stateCopy);
});
