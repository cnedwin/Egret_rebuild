import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { data, enemyOf } from '../src/data.ts';
import { launch, tick, idle } from './fixtures.ts';
import { buildIndex, nearby, reindexMove } from '../src/spatial.ts';
import { nearest } from '../src/combat.ts';
import { makeFoe } from '../src/enemies.ts';
import { restore, snapshot, state } from '../src/state.ts';

function field(kinds:string[],x=100,y=0) {
  const r=launch(); r.owned={};data.waves[0].rate=0;
  r.foes=kinds.map((kind,i)=>({id:i+1,kind,x,y,hp:enemyOf(kind).hp,telegraph:0,flash:0,facing:-1}));
  r.nextId=kinds.length+1;
  return r;
}
test('crabs flank while moths track directly and sailfish swing away from the pursuit line',()=>{
  const r=field(['crab','moth','fish'],200);
  let excursion=0;
  for(let i=0;i<12;i++) {step(tick,idle);excursion=Math.max(excursion,Math.abs(r.foes[2].y))}
  assert.ok(Math.abs(r.foes[0].y)>3);
  assert.equal(r.foes[1].y,0);
  assert.ok(excursion>8);
});
test('a snail stops inside its shell for 0.15 seconds after being struck',()=>{
  const r=field(['snail']);r.owned.wire=1;r.cooldowns.wire=0;
  step(tick,idle);const f=r.foes[0],x=f.x;
  assert.equal(f.action,'shell');
  step(.1,idle);assert.equal(f.x,x);
  step(.13,idle);assert.ok(f.x<x);
});
test('gull locks its line for 0.55s then travels 123 units independent of player turns',()=>{
  const r=field(['gull'],450);const f=r.foes[0];f.nextAttack=0;
  step(tick,idle);assert.equal(f.action,'windup');
  const x=f.x,y=f.y,target=[f.targetX,f.targetY];
  step(.5,{x:0,y:1});assert.equal(f.x,x);assert.deepEqual([f.targetX,f.targetY],target);
  step(.75,{x:0,y:1});assert.ok(x-f.x>=123);assert.ok(Math.abs(f.y-y)<4);
});
test('jelly shoots a real travelling short wave only after a 0.7 second warning',()=>{
  const r=field(['jelly'],120);r.foes[0].nextAttack=0;
  step(tick,idle);assert.equal(r.foes[0].action,'windup');
  step(.62,idle);assert.equal(r.shots.length,0);
  step(.12,idle);assert.equal(r.shots.length,1);
  assert.ok(Math.abs(r.shots[0].vx+130)<.001);
  step(1.05,idle);assert.equal(r.hp,89);assert.equal(r.shots.length,0);
});
test('one contact takes the highest simultaneous damage and each enemy drops its own XP',()=>{
  const r=field(['moth','snail'],0);
  step(tick,idle);assert.equal(r.hp,88);
  r.owned.bell=1;r.cooldowns.bell=0;
  for(const f of r.foes){f.hp=1;f.x=80}
  const events=step(tick,idle);assert.equal(r.kills,2);
  assert.deepEqual(events.filter(e=>e.type==='hit').map(e=>e.enemy),['moth','snail']);
  assert.deepEqual(events.filter(e=>e.type==='kill').map(e=>e.enemy),['moth','snail']);
  assert.equal(r.gems.reduce((sum,g)=>sum+g.value,0),4);
});

test('the horde index excludes distant cells and updates a knocked foe crossing the 64-unit boundary',()=>{
  const r=field(Array(240).fill('moth'));
  for(let i=0;i<r.foes.length;i++) {r.foes[i].x=(i%24)*40;r.foes[i].y=Math.floor(i/24)*40}
  const f=r.foes[0];f.x=63;f.y=-30;
  buildIndex(r);
  assert.ok(nearby(r,60,-30,16).length < 20);
  assert.equal(nearest(r,{x:60,y:-30},15)?.id,f.id);
  f.x=72;
  reindexMove(r,f,63,-30);
  assert.ok(!nearby(r,20,-30,1).includes(f));
  assert.equal(nearest(r,{x:73,y:-30},4)?.id,f.id);
});

test('a defeated formation gull is recycled only as a fresh gull in the same voyage, with deterministic restoration',()=>{
  const r=field([],0);
  const spent=makeFoe(r,'gull',70,0),oldId=spent.id;
  Object.assign(spent,{hp:1,telegraph:0,formationAt:198,slotIndex:8,action:'windup',actionLeft:.45,
    targetX:34,targetY:55,dashX:.2,dashY:.8,wickReady:563,netReady:749,fanVolley:762});
  r.foes.push(spent);r.owned.wire=1;r.cooldowns.wire=0;
  const kills=step(tick,idle).filter(e=>e.type==='kill'),saved=snapshot();
  assert.equal(kills[0].targetId,oldId);assert.equal(r.foes.length,0);
  const crab=makeFoe(r,'crab',17,0);r.foes.push(crab);
  assert.notEqual(crab,spent);
  const fresh=makeFoe(r,'gull',221,33);r.foes.push(fresh);
  assert.equal(fresh,spent);
  assert.ok(fresh.id>crab.id && crab.id>oldId);
  assert.equal(fresh.kind,'gull');assert.equal(fresh.hp,20);assert.equal(fresh.telegraph,.4);
  assert.equal(fresh.action,'walk');assert.equal(fresh.flash,0);
  assert.equal(fresh.nextAttack,r.time+.4+4);
  for(const key of ['formationAt','slotIndex','targetX','targetY','dashX','dashY','wickReady','netReady','fanVolley'])
    assert.equal(fresh[key as keyof typeof fresh],undefined);
  assert.deepEqual(kills.map(e=>e.targetId),[oldId]);
  const replay=snapshot();
  assert.ok(restore(saved));const resumed=state.run!;
  resumed.foes.push(makeFoe(resumed,'crab',17,0),makeFoe(resumed,'gull',221,33));
  assert.deepEqual(snapshot(),replay);
  assert.notEqual(resumed.foes[1],spent);
});
