import test from 'node:test';
import assert from 'node:assert/strict';
import { steer } from '../src/autoplay.ts';
import { fresh } from './fixture.ts';
import { advanceBoss, damageBoss, enterArena } from '../src/boss.ts';
import { bossMoveOf, content, gridQuery } from '../src/data.ts';
import { currentLevel, emptyState, restore, snapshot, startRun } from '../src/state.ts';
import { step, type FrameEvent } from '../src/rules.ts';

function rehearsal(){
  const s=startRun('anvil',fresh('anvil'),'sky'),level=currentLevel(s),arena=level.arena!;
  const events:FrameEvent[]=[],hits:{id:string;damage:number}[]=[];
  Object.assign(s.player,{x:arena.spawn.x-120,y:arena.spawn.y});
  enterArena(s,level,events);
  const b=s.boss!,tile=gridQuery(level);
  function tick(){
    s.ticks++;s.elapsed=s.ticks/60;
    advanceBoss(s,level,tile,events,(_,damage,__,___,id)=>hits.push({id,damage}));
  }
  function until(predicate:()=>boolean){
    for(let f=0;f<400&&!predicate();f++)tick();
    assert.ok(predicate(),'The boss reached the scheduled cue');
  }
  function turned(){
    assert.equal(damageBoss(s,999,0,events),170);
    assert.equal(b.intent,'flip');
    assert.equal(damageBoss(s,1,0,events),0);
    until(()=>b.moveId==='seamer-weft');
    assert.equal(s.ticks,57);
  }
  return {s,b,level,arena,events,hits,tick,until,turned};
}

test('量天先跺尺0.54秒，再前冲196像素，整次冲撞只伤17一次',()=>{
  const {s,b,arena,until,hits}=rehearsal();
  assert.equal(b.hp,340);assert.equal(b.moveId,'seamer-measure');
  until(()=>b.intent==='active');assert.equal(s.ticks,33);
  until(()=>b.intent==='recover');
  assert.ok(Math.abs(arena.spawn.x-b.x-196)<.0001);
  assert.deepEqual(hits,[{id:'seamer-measure',damage:17}]);
});

test('钉角三个42宽印同时定点预亮0.70秒，空隙安全，每根地钉都伤14',()=>{
  for(const position of [0,1,2,'gap'] as const){
    const {s,b,until,hits}=rehearsal();
    until(()=>b.moveId==='seamer-pins');
    const at=s.ticks,marks=b.marks!.slice();
    assert.equal(marks.length,3);assert.equal(bossMoveOf(b.moveId).reach*2,42);
    s.player.x=position==='gap'?(marks[0]+marks[1])/2:marks[position];
    until(()=>b.intent==='active');assert.equal(s.ticks-at,42);
    assert.deepEqual(b.marks,marks);
    until(()=>b.intent==='recover');
    assert.deepEqual(hits.filter(h=>h.id==='seamer-pins').map(h=>h.damage),position==='gap'?[]:[14]);
  }
});

test('抽经先低后高80，横扫240；两次起手间隔0.42秒，落地可避高线',()=>{
  for(const stance of ['both','ground','outside'] as const){
    const {s,b,until,turned,hits}=rehearsal();turned();
    assert.equal(b.phase,2);assert.equal(b.hp,170);
    const at=s.ticks,move=bossMoveOf(b.moveId);
    assert.equal(move.distance,240);assert.equal(move.highLine,80);
    s.player.x=b.x+b.facing*(stance==='outside'?275:140);
    until(()=>b.intent==='active');assert.equal(s.ticks-at,32);
    const first=s.ticks;
    until(()=>b.strikeIndex===1);
    if(stance==='both')s.player.y=b.y-70;
    until(()=>b.intent==='active');assert.equal(s.ticks-first,26);
    until(()=>b.intent==='recover');
    assert.deepEqual(hits.map(h=>h.damage),stance==='outside'?[]:stance==='ground'?[15]:[15,15]);
  }
});

test('合白定住88宽安全孔0.82秒，孔外两边都伤22；翻面开签、落幕须击倒首领',()=>{
  for(const side of [-1,0,1]){
    const {s,b,until,turned,hits,events,level}=rehearsal();turned();
    until(()=>b.moveId==='seamer-close');
    const at=s.ticks,hole=b.marks![0],r=bossMoveOf(b.moveId).reach;
    assert.equal(r*2,88);
    s.player.x=hole+side*(r-content.rules.motion.width/2+1);
    const resumed=emptyState();assert.ok(restore(snapshot(s),resumed));assert.deepEqual(resumed.boss?.marks,[hole]);
    until(()=>b.intent==='active');
    assert.equal(s.ticks-at,50);assert.deepEqual(b.marks,[hole]);
    until(()=>b.intent==='recover');
    assert.deepEqual(hits.filter(h=>h.id==='seamer-close').map(h=>h.damage),side?[22]:[]);
    assert.deepEqual(s.foes.filter(f=>f.id.startsWith('seamer/peg-')).map(f=>f.id),['seamer/peg-1','seamer/peg-2']);
    Object.assign(s.player,level.goal);step(s,{move:0});assert.equal(s.outcome,'playing');
    assert.equal(damageBoss(s,999,0,events),170);
    Object.assign(s.player,level.goal);step(s,{move:0});assert.equal(s.outcome,'won');
  }
});

test('三位侠客从补天台入口以正常操作走到幕穗，走过四招并让签偶在合击中散成纸屑',()=>{
  for(const hero of ['needle','reed','anvil']){
    const s=startRun(hero,fresh(hero),'sky');
    const moves=new Set<string>(),events=new Set<string>();
    while(s.outcome==='playing' && s.ticks<60*90){
      for(const event of step(s,steer(s))){
        if(event.type==='bossStrike')moves.add(event.kind!);
        if(event.type==='bossFlip'||event.type==='bossDeath'||event.type==='trioShred')events.add(event.type);
      }
    }
    assert.equal(s.outcome,'won',hero);
    assert.deepEqual([...moves].sort(),['seamer-close','seamer-measure','seamer-pins','seamer-weft']);
    assert.deepEqual([...events].sort(),['bossDeath','bossFlip','trioShred']);
  }
});
