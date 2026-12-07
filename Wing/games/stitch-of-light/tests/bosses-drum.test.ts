import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { bossOf, gridQuery } from '../src/data.ts';
import { enterArena, damageBoss, advanceBoss } from '../src/boss.ts';
import { currentLevel, startRun, emptyState, snapshot, restore, report } from '../src/state.ts';
import { step, type FrameEvent } from '../src/rules.ts';

function arena() {
  const s = startRun('anvil', fresh('anvil'), 'drum');
  const level = currentLevel(s), gate = level.arena!, events: FrameEvent[] = [];
  Object.assign(s.player,{x:gate.entryX, y:gate.spawn.y});
  enterArena(s,level,events);
  return {s,b:s.boss!,level,gate,events};
}

test('鼓门提线：进场落一签，过半伤害截到 100，撤销预兆与飞弹；新招等待完整 57 帧', () => {
  const {s,b,level,events,gate} = arena();
  enterArena(s,level,events);
  assert.equal(b.hp,200);
  assert.equal(b.moveId,'drum-tap');
  assert.equal(s.foes.filter(f => f.id === 'drum/peg-1').length,1);
  Object.assign(s.player,level.goal);
  step(s,{move:0});
  assert.equal(s.outcome,'playing');
  s.projectiles.push({id:'old',ownerId:'seed',facing:1,remaining:5,x:0,y:0});
  s.windShots.push({id:'old-wind',moveId:'drum-wind',x:0,y:0,remaining:5,facing:1});
  assert.equal(damageBoss(s,999,40,events),100);
  assert.equal(b.push,10);
  assert.equal(report(s).bossPhase,2);
  assert.equal(b.moveId,'');
  assert.equal(b.clock,.95);
  assert.deepEqual([s.projectiles,s.windShots],[[],[]]);
  assert.equal(damageBoss(s,999,0,events),0);
  assert.equal(s.foes.filter(f=>f.id==='drum/peg-2').length,1);
  const second = s.foes.find(f=>f.id==='drum/peg-2')!;
  assert.equal(Math.abs(second.x-b.x),Math.abs(gate.secondPegOffset));
  for (let frame=1; frame<=56; frame++) {
    step(s,{move:-1});
    assert.equal(b.intent,'flip');
    assert.equal(damageBoss(s,999,0,events),0);
  }
  step(s,{move:0});
  assert.equal(b.intent,'windup');
  assert.equal(b.moveId,'drum-double');
  assert.equal(s.outcome,'playing');
  assert.equal(damageBoss(s,999,0,events),100);
  assert.equal(b.intent,'dead');
  assert.equal(s.outcome,'playing');
  Object.assign(s.player,level.goal);
  step(s,{move:0});
  assert.equal(s.outcome,'won');
  assert.equal(events.filter(e=>e.type==='bossFlip').length,1);
});

test('拍鼓正面 82，滚圈走足 178；双耳拍两次相隔 18 帧；风纹飞 265、离地 26 可跳', () => {
  const {s,b,level,events} = arena(), tile=gridQuery(level);
  const hits: {frame:number; id:string; damage:number}[] = [];
  function tick() {
    s.ticks++;
    const log: FrameEvent[] = [];
    advanceBoss(s,level,tile,log,(_,damage,__,___,id)=>hits.push({frame:s.ticks,id,damage}));
    events.push(...log);
    return log;
  }
  s.player.x=b.x-82;
  for (let i=0;i<160 && b.moveId !== 'drum-roll';i++) tick();
  assert.deepEqual(hits.map(h=>[h.id,h.damage]),[['drum-tap',13]]);
  const startX=b.x;
  s.player.x=b.x-110;
  while (!(b.moveId==='drum-roll' && b.intent==='recover') && s.ticks < 300) tick();
  assert.ok(Math.abs(startX-b.x-178)<.001);
  assert.ok(hits.some(h=>h.id==='drum-roll'&&h.damage===15));
  damageBoss(s,100,0,events);
  s.player.x=b.x+90;
  while (b.moveId!=='drum-wind' && s.ticks<500) tick();
  const pair=hits.filter(h=>h.id==='drum-double');
  assert.equal(pair.length,2);
  assert.equal(pair[1].frame-pair[0].frame,18);
  assert.deepEqual(pair.map(h=>h.damage),[10,10]);
  s.player.x=b.x+100;
  s.player.y=b.y-26;
  while (!s.windShots.length && s.ticks<650) tick();
  assert.equal(s.windShots.length,1);
  let frames=1;
  while (s.windShots.length && frames<120) {tick(); frames++;}
  assert.equal(frames,Math.ceil(265/205*60));
  assert.ok(!hits.some(h=>h.id==='drum-wind'));
  s.windShots.push({id:'return',moveId:'drum-wind',x:s.player.x-80,y:b.y,remaining:265,facing:1});
  s.player.y=b.y;
  while (s.windShots.length) tick();
  assert.ok(hits.some(h=>h.id==='drum-wind' && h.damage===17));
});

test('首领逐步续演：翻面和风纹途中重载，签卒与节拍不重放', () => {
  const {s,b,events,level} = arena(), resumed=emptyState();
  damageBoss(s,120,0,events);
  for (let i=0;i<19;i++) step(s,{move:0});
  assert.ok(restore(snapshot(s),resumed));
  for (let i=0;i<300;i++) {
    assert.deepEqual(step(s,{move:0}),step(resumed,{move:0}));
    if (s.windShots.length) break;
  }
  assert.equal(s.windShots.length,1);
  assert.deepEqual(s,resumed);
  assert.ok(restore(snapshot(s),resumed));
  for (let i=0;i<20;i++) assert.deepEqual(step(s,{move:0}),step(resumed,{move:0}));
  assert.deepEqual(s,resumed);
  const bad = snapshot(s);
  bad.run.boss!.hp=bossOf(b.id).hp;
  assert.equal(restore(bad,resumed),false);
  assert.ok(level.arena);
});
