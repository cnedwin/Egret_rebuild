import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { snapshot, restore, state } from '../src/state.ts';
import { hazardContains } from '../src/encounters.ts';
import { launch, tick, idle } from './fixtures.ts';

test('the four tide bells introduce four different elites once and retain a separate population allowance',()=>{
  const r=launch();r.owned={};r.foes=[];
  for(const [i,name] of ['barge','prow','helm','ray'].entries()) {
    r.time=(i+1)*120-tick;
    const events=step(tick,idle);
    const active=r.foes.find(f=>f.kind===name)!;
    assert.equal(active.rank,'elite');assert.equal(active.hp,[420,720,980,1250][i]);
    assert.ok(events.some(e=>e.type==='encounterStart' && e.enemy===name));
    assert.equal(r.strongAlive,i+1);
  }
  const saved=snapshot();assert.ok(restore(saved));step(tick,idle);
  assert.equal(state.run!.foes.filter(f=>f.rank==='elite').length,4);
});

test('claw sector, forward charge, hollow ring and two lanes have distinct hit shapes and safe regions',()=>{
  for(const [i,kind] of ['claw','ram','hollow','lanes'].entries()) {
    const r=launch();r.owned={};r.foes=[];r.time=(i+1)*120-tick;
    step(tick,idle);const f=r.foes.find(f=>f.rank==='elite')!;
    f.telegraph=0;f.x=0;f.y=0;r.x=100;r.y=0;f.nextAttack=0;step(tick,idle);
    const h=f.hazard!;
    assert.equal(h.kind,kind);assert.equal(h.phase,'warn');
    if (kind==='claw') {assert.ok(hazardContains(h,{x:60,y:0}));assert.ok(!hazardContains(h,{x:-40,y:0}))}
    if (kind==='hollow') {assert.ok(hazardContains(h,{x:110,y:0}));assert.ok(!hazardContains(h,{x:65,y:0}))}
    if (kind==='lanes') {
      assert.equal(h.gap,48);assert.ok(!hazardContains(h,{x:100,y:0}));
      assert.ok(hazardContains(h,{x:100,y:24+h.width/2}));
    }
    if (kind==='ram') {
      assert.ok(hazardContains(h,{x:180,y:0}));assert.ok(!hazardContains(h,{x:100,y:60}));
      const startX=f.x;r.x=0;r.y=150;step(.9+h.activeDuration+.001,idle);
      assert.ok(Math.abs(f.x-startX-220)<.01);
    }
  }
});

test('a defeated elite drops a 12-coin bag which must fly to the keeper before it credits the wallet',()=>{
  const r=launch();r.time=120-tick;step(tick,idle);
  const f=r.foes.find(f=>f.rank==='elite')!;
  r.foes=[f];f.x=r.x+100;f.y=r.y;f.hp=1;f.telegraph=0;r.cooldowns.wire=0;
  step(tick,idle);
  assert.equal(r.eliteKills,1);assert.equal(r.bags[0].value,12);assert.equal(r.coins,0);
  assert.equal(r.gems.reduce((a,g)=>a+g.value,0),24);
  r.x=r.bags[0].x-35;
  step(.3,idle);assert.equal(r.bags.length,0);assert.equal(r.coins,12);
  const receipt=snapshot();restore(receipt);step(tick,idle);assert.equal(state.run!.coins,12);
});

test('an elite takes three units of knockback and its damaging sector stays inert during warning',()=>{
  const r=launch();r.foes=[];r.time=120-tick;r.owned={};
  step(tick,idle);const f=r.foes.find(f=>f.kind==='barge')!;
  r.foes=[f];f.x=65;f.y=0;f.telegraph=0;f.nextAttack=0;
  r.owned.wire=1;r.cooldowns.wire=0;
  step(tick,idle);assert.equal(f.x,68);assert.equal(f.hp,408);
  r.owned={};step(.65,idle);assert.equal(r.hp,100);
  step(.2,idle);assert.equal(r.hp,83);
  assert.equal(f.hazard!.hit,true);
});

test('320 ordinary enemies leave five independent places for four elites and one whale',()=>{
  const r=launch();r.owned={};r.foes=Array.from({length:320},(_,i)=>
    ({id:i+1,kind:'moth',x:350,y:240,hp:12,flash:0,telegraph:8,facing:-1}));r.nextId=321;
  for(const at of [120,240,360,480,540]){r.time=at-tick;step(tick,idle)}
  assert.equal(r.foes.filter(f=>!f.rank).length,320);
  assert.equal(r.foes.length,325);assert.equal(r.strongAlive,5);
  assert.equal(new Set(r.foes.map(f=>f.id)).size,325);
  assert.equal(r.bossHp,2400);
});
