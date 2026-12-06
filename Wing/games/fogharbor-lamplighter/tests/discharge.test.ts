import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { makeFoe } from '../src/enemies.ts';
import { step } from '../src/rules.ts';
import { restore,snapshot,state } from '../src/state.ts';
import { launch,tick,idle } from './fixtures.ts';

function swarm(weapon:'wire'|'bell') {
  const r=launch(9);r.owned={[weapon]:5};r.passives=weapon==='wire'?{braid:1}:{shell:1};
  r.evolved={[weapon]:weapon==='wire'?'grid':'echo'};r.charges={[weapon]:18};r.cooldowns={[weapon]:9};
  r.foes=[];data.waves[0].rate=0;
  for(const slot of data.formationSlots){const f=makeFoe(r,slot.enemy,slot.x,slot.y);f.telegraph=0;r.foes.push(f)}
  r.gems.push({id:r.nextId++,x:380,y:-180,value:11,pulling:false,speed:0});
  r.bags.push({id:r.nextId++,x:390,y:190,value:12,pulling:false,speed:0,kind:'elite'});
  return r;
}
for(const weapon of ['wire','bell'] as const) test(weapon+' sweeps the actual full formation in stable order, then admits exactly its XP before any card',()=>{
  const r=swarm(weapon), xp=11+r.foes.reduce((n,f)=>n+data.enemies.find(e=>e.id===f.kind)!.xp,0);
  const start=step(tick,idle);assert.ok(start.some(e=>e.type==='pulseWindup'));assert.equal(r.kills,0);
  assert.equal(start.find(e=>e.type==='pulseWindup')!.value,240);
  step(.23,idle);assert.equal(r.kills,0);
  step(.17,idle);assert.ok(r.discharge!.cursor>0 && r.discharge!.cursor<240);
  const s=snapshot(),events=step(.4,idle),post=snapshot();
  assert.equal(r.bestDischargeKills,240);assert.equal(r.kills,240);
  assert.equal(r.phase,'field');assert.ok(r.galaxy && r.galaxy.pending>0);
  assert.ok(restore(s));assert.deepEqual(step(.4,idle),events);assert.deepEqual(snapshot(),post);
  const resumed=state.run!;
  step(1.4,idle);assert.equal(resumed.picked,xp);assert.equal(resumed.lastGalaxyValue,xp);
  assert.equal(resumed.lastGalaxyCredited,xp);assert.equal(resumed.coins,0);assert.equal(resumed.bags.filter(b=>b.kind==='elite').length,1);
  assert.equal(resumed.phase,'draft');
});

test('chain chooses nearest unused bodies with stable ID ties, while a wave proceeds outwards from the camera',()=>{
  for(const [weapon,expected] of [['wire',[2,3,4,1]],['bell',[2,4,3,1]]] as const){
    const r=swarm(weapon);r.gems=[];data.rules.chargeThreshold=4;
    data.moth.speed=0;
    r.foes=[[1,-100,0],[4,-40,0],[3,41,7],[2,40,0]].map(([id,x,y])=>
      ({id,kind:'moth',hp:12,telegraph:0,flash:0,facing:-1,x,y}));
    r.nextId=8;
    const hits=step(.7,idle).filter(e=>e.type==='pulseHit');
    assert.deepEqual(hits.map(e=>e.targetId),expected);
    assert.equal(new Set(hits.map(e=>e.castId)).size,1);
    assert.equal(new Set(hits.map(e=>e.targetId)).size,4);
  }
});

test('a full pool of off-camera old stars keeps its own XP when the discharge claims the visible horde',()=>{
  const r=swarm('wire'),xp=r.foes.reduce((n,f)=>n+data.enemies.find(e=>e.id===f.kind)!.xp,0);
  r.gems=Array.from({length:data.rules.gemCap},()=>({id:r.nextId++,x:526,y:317,value:2,pulling:false,speed:0}));
  step(2.1,idle);
  assert.equal(r.picked,xp);assert.equal(r.lastGalaxyValue,xp);assert.equal(r.lastGalaxyCredited,xp);
  assert.equal(r.gems.reduce((n,g)=>n+g.value,0),data.rules.gemCap*2);
  assert.ok(r.gems.length<=data.rules.gemCap);
});

test('a maxed star scale credits the physical 240-enemy return at 125% of its actual face value',()=>{
  const r=swarm('wire');r.campRanks={scale:5};
  const face=11+r.foes.reduce((n,f)=>n+data.enemies.find(e=>e.id===f.kind)!.xp,0);
  step(2.1,idle);
  assert.equal(r.lastGalaxyValue,face);assert.equal(r.picked,Math.floor(face*1.25));
  assert.equal(r.lastGalaxyCredited,r.picked);assert.equal(r.xpRemainder,face*1.25-r.picked);
});
test('a completed charge holds below the threshold and a nearby elite receives one 90-point pulse',()=>{
  const r=swarm('wire');r.foes=r.foes.slice(0,2);r.cooldowns.wire=9;
  step(.6,idle);assert.equal(r.discharge,null);assert.equal(r.charges.wire,18);
  const f=makeFoe(r,'barge',80,0);f.rank='elite';f.encounterId='barge';f.telegraph=0;r.foes.push(f);
  const hits=step(.8,idle).filter(e=>e.type==='pulseHit' && e.targetId===f.id);
  assert.equal(hits.length,1);assert.equal(hits[0].value,90);
});

test('the first pressure starts an eighteen-combat-second charge and a nearby elite cannot fire it early',()=>{
  const r=launch();r.foes=[];data.waves[0].rate=0;r.owned.wire=5;r.passives.braid=1;
  r.evolved.wire='grid';r.evolutionQueue=['wire'];r.cooldowns.wire=100;
  step(.70,idle);
  const first=r.time;
  assert.ok(Math.abs(r.charges.wire)<1e-7);
  while(r.time<first+17.80)step(tick,idle);
  const f=makeFoe(r,'barge',80,0);f.telegraph=0;f.rank='elite';f.hp=420;f.encounterId='barge';f.nextAttack=100;
  r.foes.push(f);r.cooldowns.wire=100;
  assert.ok(!step(.10,idle).some(e=>e.type==='pulseWindup'));
  let start=0;
  for(let i=0;i<8;i++)if(step(tick,idle).some(e=>e.type==='pulseWindup'))start=r.time;
  assert.ok(start-first>=18-1e-7 && start-first<=18+tick);
});

test('a charged chain waits one foe below the configured threshold and starts when the last visible foe arrives',()=>{
  const r=swarm('wire'),threshold=data.rules.chargeThreshold;
  const last=r.foes[threshold-1];r.foes.length=threshold-1;
  r.cooldowns.wire=100;
  assert.ok(!step(tick,idle).some(e=>e.type==='pulseWindup'));
  r.foes.push(last);
  const windup=step(tick,idle).filter(e=>e.type==='pulseWindup');
  assert.equal(windup.length,1);assert.equal(windup[0].value,threshold);
});
